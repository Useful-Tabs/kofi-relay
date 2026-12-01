# Changelog

## 0.0.2-alpha (2026-12-01)

- Ko-fi's "Send test" (its fixed test transaction id) is answered 200 but never kept, so a test is
  never counted as income. Real payments are unaffected.
- Deploy with Wrangler only. `cloudflare.config.ts` is removed: `cf deploy` 0.15.0 could not
  build this Worker.

## 0.0.1-alpha (2026-12-01)

First public version. Alpha: it works and is tested, but the layout and names may still change
before 0.1.0. Pin to a release tag if you depend on it.
