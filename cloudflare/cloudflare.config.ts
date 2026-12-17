import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "zendabot",
    compatibilityDate: "2026-12-01",
    entrypoint: "worker/index.ts",
    env: {
      DB: bindings.d1({
        id: "b160ac26-0fb9-4d30-bd66-efa4ce604160",
        name: "zendabot-db",
      }),
      AI: bindings.ai(),
      ASSETS: bindings.assets(),
    },
  },
});
