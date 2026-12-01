# kofi-relay

A Cloudflare Worker that receives Ko-fi webhooks, keeps only id, amount, currency and day for 35 days, and serves them to your own script.

Ko-fi has no API for past payments. It only sends a webhook for each one. This Worker receives
them and lets your own script read them back. It runs on Cloudflare's free plan with one KV
namespace.

- `POST /kofi`: Ko-fi's webhook, accepted only with your verification token.
- `GET /events?since=YYYY-MM-DD` with `Authorization: Bearer <READ_TOKEN>`: the events since that day.

It keeps an id, the type, amount, currency, day and up to 200 characters of the public message
or tier name. Never a name, email or address. Each entry expires after 35 days. Tokens are
compared in constant time, and an unset secret never matches.

## Set up

1. Ko-fi: Settings, More, API. Copy the **verification token**.
2. Make a read token: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
3. Deploy with Wrangler: copy `wrangler.toml.example` to `wrangler.toml`, create the KV namespace
   (`wrangler kv namespace create KOFI`) and put its id in, set both secrets with
   `wrangler secret put KOFI_VERIFICATION_TOKEN` and `wrangler secret put READ_TOKEN`, then
   `wrangler deploy`. A custom domain route works as well as the `workers.dev` address.
4. Ko-fi: set the webhook URL to `<your worker address>/kofi` and send a test.
5. Ko-fi's **Send test** gets a 200, so Ko-fi shows it arrived, but it is never kept: a test payment
   is not income.
6. Read it back:

   ```sh
   curl -s -H "authorization: Bearer <read token>" "<your worker address>/events?since=2026-01-01"
   ```

## Develop

```sh
node --test
```

The tests run the Worker's handler in Node with a stand-in for KV.

This repository is exported from an upstream monorepo. See `CONTRIBUTING.md` for how pull
requests are handled, and `SECURITY.md` to report a vulnerability.
