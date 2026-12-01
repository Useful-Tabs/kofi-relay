import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, keep } from '../worker.mjs';

// A stand-in for a Workers KV namespace: put with options, get, list by prefix.
function kv() {
  const store = new Map();
  return {
    store,
    async put(key, value, opts) { store.set(key, { value, opts }); },
    async get(key) { return store.get(key)?.value ?? null; },
    async list({ prefix }) { return { keys: [...store.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true }; },
  };
}

const env = () => ({ KOFI: kv(), KOFI_VERIFICATION_TOKEN: 'verify-me', READ_TOKEN: 'read-me' });
const payment = (over = {}) => ({
  verification_token: 'verify-me', kofi_transaction_id: 'tx-1', type: 'Donation', amount: '5.00', currency: 'usd',
  timestamp: '2026-01-05T10:00:00Z', from_name: 'Pat', email: 'pat@example.com', message: 'for the csv tool', is_public: true, ...over,
});
const post = (data) => {
  const body = new FormData();
  if (data !== undefined) body.set('data', typeof data === 'string' ? data : JSON.stringify(data));
  return new Request('https://relay.example/kofi', { method: 'POST', body });
};
const get = (query = '', token) => new Request(`https://relay.example/events${query}`, { headers: token === undefined ? {} : { authorization: `Bearer ${token}` } });

test('keep holds the amount, day and public note, never the name or email', () => {
  const kept = keep(payment());
  assert.deepEqual(kept, { id: 'tx-1', type: 'Donation', amount: 5, currency: 'USD', day: '2026-01-05', note: 'for the csv tool' });
  assert.equal(keep(payment({ is_public: false })).note, '');
  for (const bad of [{ amount: '0' }, { amount: 'x' }, { timestamp: 'never' }, { kofi_transaction_id: '', message_id: '' }]) assert.equal(keep(payment(bad)), null, JSON.stringify(bad));
});

test('a webhook with the right token is stored for 35 days', async () => {
  const e = env();
  const res = await handle(post(payment()), e);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, kept: true });
  const [[key, { value, opts }]] = [...e.KOFI.store];
  assert.equal(key, 'e:2026-01-05:tx-1');
  assert.equal(opts.expirationTtl, 35 * 86400);
  assert.ok(!value.includes('Pat') && !value.includes('example.com'));
});

test('a webhook with a wrong or missing token, or no data, is refused and stores nothing', async () => {
  const e = env();
  assert.equal((await handle(post(payment({ verification_token: 'guess' })), e)).status, 403);
  assert.equal((await handle(post(payment({ verification_token: undefined })), e)).status, 403);
  assert.equal((await handle(post(undefined), e)).status, 400);
  assert.equal((await handle(post('not json'), e)).status, 400);
  assert.equal(e.KOFI.store.size, 0);
});

test('an unset secret never matches an empty token', async () => {
  const e = { ...env(), KOFI_VERIFICATION_TOKEN: '', READ_TOKEN: '' };
  assert.equal((await handle(post(payment({ verification_token: '' })), e)).status, 403);
  assert.equal((await handle(get('', ''), e)).status, 401);
});

test('events need the read token and honour since', async () => {
  const e = env();
  await handle(post(payment()), e);
  await handle(post(payment({ kofi_transaction_id: 'tx-2', timestamp: '2026-02-01T00:00:00Z' })), e);
  assert.equal((await handle(get(), e)).status, 401);
  assert.equal((await handle(get('', 'wrong'), e)).status, 401);
  const all = await (await handle(get('', 'read-me'), e)).json();
  assert.deepEqual(all.events.map((x) => x.id), ['tx-1', 'tx-2']);
  const later = await (await handle(get('?since=2026-01-10', 'read-me'), e)).json();
  assert.deepEqual(later.events.map((x) => x.id), ['tx-2']);
});

test("Ko-fi's Send test is answered like a payment but never kept, and does not block real ones", async () => {
  const e = env();
  const res = await handle(post(payment({ kofi_transaction_id: '00000000-1111-2222-3333-444444444444' })), e);
  assert.equal(res.status, 200, 'Ko-fi still sees it arrive');
  assert.deepEqual(await res.json(), { ok: true, kept: false });
  assert.equal(e.KOFI.store.size, 0);
  assert.equal((await (await handle(post(payment()), e)).json()).kept, true);
  assert.equal(e.KOFI.store.size, 1);
});

test('anything else is not found', async () => {
  assert.equal((await handle(new Request('https://relay.example/'), env())).status, 404);
});
