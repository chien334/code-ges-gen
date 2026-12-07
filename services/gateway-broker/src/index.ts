import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { PostgresStore } from "./db/postgres-store.ts";
import { HttpLiteLLMClient } from "./litellm/client.ts";

async function main(): Promise<void> {
  const config = loadConfig();
  if (!config.databaseUrl) {
    throw new Error("DATABASE_URL environment variable is required");
  }
  if (!config.litellmMasterKey) {
    console.warn("LITELLM_MASTER_KEY is empty; gateway requests may be rejected by LiteLLM");
  }

  const store = new PostgresStore(config.databaseUrl);
  await store.init();

  const litellm = new HttpLiteLLMClient(config.litellmUrl, config.litellmMasterKey);
  const app = createApp({ config, store, litellm });

  await app.bootstrapAdmin();
  app.startMaintenance();

  const server = Bun.serve({
    hostname: config.host,
    port: config.port,
    fetch(req, srv) {
      return app.fetch(req, srv);
    },
  });

  console.log(
    JSON.stringify({
      event: "server_started",
      service: "codevista-gateway-broker",
      url: `http://${server.hostname}:${server.port}`,
      public_base_url: config.publicBaseUrl,
      public_gateway_url: config.publicGatewayUrl,
    }),
  );

  const shutdown = async () => {
    app.stopMaintenance();
    await server.stop(true);
    await store.close();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

if (import.meta.main) {
  main().catch((err) => {
    console.error("Fatal startup error:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
