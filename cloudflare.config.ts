// Deploy from this folder with `cf deploy --secrets-file <file>`. Free plan: one Worker, one KV namespace.
import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'kofi-relay',
    entrypoint: './worker.mjs',
    compatibilityDate: '2026-11-30',
    env: {
      KOFI: bindings.kv(),
      KOFI_VERIFICATION_TOKEN: bindings.secret(),
      READ_TOKEN: bindings.secret(),
    },
  },
});
