// The Ko-fi relay. A Cloudflare Worker on the free plan with one KV namespace. Ko-fi can only push
// a webhook for each payment, and a reader on a private machine has no public address, so this
// receives them and the reader fetches them back.
//
//   POST /kofi          Ko-fi's webhook: form field `data` holds the payment as JSON. Accepted only
//                       with the right verification_token (secret KOFI_VERIFICATION_TOKEN).
//   GET  /events?since=YYYY-MM-DD   for the reader, with Authorization: Bearer <READ_TOKEN>.
//
// It keeps only what an income ledger needs: an id, the type, amount, currency, day, and up to 200
// characters of the public message or tier name, used only to tell which product a gift was for.
// Never the name, email or address. Each entry expires after 35 days.
//
// Bindings: KV namespace KOFI; secrets KOFI_VERIFICATION_TOKEN and READ_TOKEN.

const TTL = 35 * 86400;
const enc = new TextEncoder();

// Constant-time comparison, so the token cannot be guessed a character at a time.
async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(String(s ?? '')))));
  const u = new Uint8Array(x);
  const v = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < u.length; i++) diff |= u[i] ^ v[i];
  return diff === 0 && Boolean(a) && Boolean(b);
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

// Ko-fi's "Send test" uses this transaction id (seen 2026-12-01: a $5 test membership payment). A
// test is answered 200 like a payment, so Ko-fi shows it arrived, but it is never kept: whoever
// reads the relay would count it as real income.
export const KOFI_TEST_ID = '00000000-1111-2222-3333-444444444444';
export const isKofiTest = (id) => String(id ?? '') === KOFI_TEST_ID;

// Ko-fi's payment -> what is kept, or null when it is not one.
export function keep(d) {
  const amount = Number(d?.amount);
  const when = Date.parse(d?.timestamp ?? '');
  const id = String(d?.kofi_transaction_id || d?.message_id || '').slice(0, 80);
  if (!id || isKofiTest(id) || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(when)) return null;
  const note = [d.tier_name, d.is_public === false ? '' : d.message].filter(Boolean).join(' ').slice(0, 200);
  return { id, type: String(d.type ?? 'Donation').slice(0, 30), amount, currency: String(d.currency ?? '').toUpperCase().slice(0, 3), day: new Date(when).toISOString().slice(0, 10), note };
}

export async function handle(request, env) {
  const url = new URL(request.url);
  if (request.method === 'POST' && url.pathname === '/kofi') {
    let data;
    try {
      const form = await request.formData();
      data = JSON.parse(String(form.get('data') ?? ''));
    } catch {
      return json({ error: 'expected form field data with JSON' }, 400);
    }
    if (!(await same(data?.verification_token, env.KOFI_VERIFICATION_TOKEN))) return json({ error: 'not from Ko-fi' }, 403);
    const entry = keep(data);
    if (!entry) return json({ ok: true, kept: false });
    await env.KOFI.put(`e:${entry.day}:${entry.id}`, JSON.stringify(entry), { expirationTtl: TTL });
    return json({ ok: true, kept: true });
  }
  if (request.method === 'GET' && url.pathname === '/events') {
    const auth = request.headers.get('authorization') ?? '';
    if (!(await same(auth.replace(/^Bearer\s+/i, ''), env.READ_TOKEN))) return json({ error: 'unauthorized' }, 401);
    const since = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('since') ?? '') ? url.searchParams.get('since') : '0000-00-00';
    const events = [];
    let cursor;
    do {
      const page = await env.KOFI.list({ prefix: 'e:', cursor });
      for (const k of page.keys) {
        if (k.name.slice(2, 12) < since) continue;
        const v = await env.KOFI.get(k.name);
        if (v) events.push(JSON.parse(v));
      }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    return json({ events });
  }
  return json({ error: 'not found' }, 404);
}

export default { fetch: (request, env) => handle(request, env) };
