import { createAgentGatewayFromEnv } from "@repo/agent";
import { createDb, createRunEventBus, ensureSchema } from "@repo/db";
import { createLogger } from "@repo/domain";
import { createWorkerRuntime } from "./runtime.js";
import { createWorkerStorageFromEnv } from "./storage.js";

const SWEEP_INTERVAL_MS = 2000;
const logger = createLogger("worker-cli");

async function main(): Promise<void> {
  const dbHandle = createDb();
  await ensureSchema(dbHandle);

  const eventBus = createRunEventBus(dbHandle);
  const gateway = createAgentGatewayFromEnv();
  const storage = createWorkerStorageFromEnv();

  const runtime = createWorkerRuntime({
    db: dbHandle.db,
    gateway,
    storage,
    eventBus,
  });

  let stopped = false;
  const shutdown = async () => {
    if (stopped) return;
    stopped = true;
    await eventBus.close();
    await dbHandle.close();
  };

  process.on("SIGINT", () => {
    void shutdown().then(() => process.exit(0));
  });
  process.on("SIGTERM", () => {
    void shutdown().then(() => process.exit(0));
  });

  logger.info({
    event: "worker.started",
    status: gateway.mode,
    message: `Started standalone worker (${gateway.mode} gateway, ${dbHandle.dialect} db)`,
  });

  while (!stopped) {
    try {
      await runtime.sweepStuckRuns();
    } catch (err) {
      logger.error({
        event: "worker.sweep_error",
        error: err,
      });
    }
    await new Promise((resolve) => setTimeout(resolve, SWEEP_INTERVAL_MS));
  }
}

void main();
