import { createAgentGatewayFromEnv, type AgentGateway } from "@repo/agent";
import {
  type AppDatabase,
  createDb,
  createRunEventBus,
  type DbHandle,
  ensureSchema,
  type RunEventBus,
} from "@repo/db";
import type { AgentAnswer } from "@repo/domain";
import {
  createWorkerRuntime,
  type ArtifactStorage,
  type WorkerRuntime,
} from "@repo/worker";
import { cleanupExpiredGuests } from "./guest";
import { logger } from "./logger";
import { createStorageFromEnv, type ObjectStorage } from "./storage";

interface ServerSingletons {
  handle: DbHandle;
  schemaPromise: Promise<void>;
  eventBus: RunEventBus;
  storage: ObjectStorage;
  gateway: AgentGateway;
  workerRuntime: WorkerRuntime | null;
  sweeperTimer: ReturnType<typeof setInterval> | null;
}

const EMBEDDED_SWEEP_INTERVAL_MS = 15_000;

const globalForServer = globalThis as unknown as {
  __goStudioServer?: ServerSingletons;
};

export function isEmbeddedWorkerEnabled(dialect: DbHandle["dialect"]): boolean {
  if (process.env.EMBED_WORKER === "true") return true;
  if (process.env.EMBED_WORKER === "false") return false;
  return dialect === "pglite";
}

function getOrCreateSingletons(): ServerSingletons {
  if (!globalForServer.__goStudioServer) {
    const handle = createDb();
    const schemaPromise = ensureSchema(handle);
    const eventBus = createRunEventBus(handle);
    const storage = createStorageFromEnv();
    const gateway = createAgentGatewayFromEnv();

    let workerRuntime: WorkerRuntime | null = null;
    let sweeperTimer: ReturnType<typeof setInterval> | null = null;

    if (isEmbeddedWorkerEnabled(handle.dialect)) {
      const workerStorage: ArtifactStorage = {
        putObject: async ({ key, body, contentType }) => {
          const savedKey = await storage.putObject(key, Buffer.from(body), {
            contentType,
          });
          return { key: savedKey };
        },
      };

      const runtime = createWorkerRuntime({
        db: handle.db,
        gateway,
        storage: workerStorage,
        eventBus,
      });
      workerRuntime = runtime;

      const runSweep = async () => {
        try {
          const swept = await runtime.sweepStuckRuns();
          if (swept.length > 0) {
            logger.info({
              event: "embedded_worker.sweep_completed",
              count: swept.length,
            });
          }
          const cleaned = await cleanupExpiredGuests(handle.db);
          if (cleaned > 0) {
            logger.info({
              event: "embedded_worker.guest_cleanup_completed",
              count: cleaned,
            });
          }
        } catch (err) {
          logger.error({
            event: "embedded_worker.sweep_failed",
            error: err,
          });
        }
      };

      void schemaPromise.then(() => {
        void runSweep();
      });

      sweeperTimer = setInterval(() => {
        void schemaPromise.then(() => runSweep());
      }, EMBEDDED_SWEEP_INTERVAL_MS);
      sweeperTimer.unref();
    }

    globalForServer.__goStudioServer = {
      handle,
      schemaPromise,
      eventBus,
      storage,
      gateway,
      workerRuntime,
      sweeperTimer,
    };
  }
  return globalForServer.__goStudioServer;
}

export function getDbHandle(): DbHandle {
  return getOrCreateSingletons().handle;
}

export function getDb(): AppDatabase {
  return getOrCreateSingletons().handle.db;
}

export async function ensureDbReady(): Promise<AppDatabase> {
  const singletons = getOrCreateSingletons();
  await singletons.schemaPromise;
  return singletons.handle.db;
}

export function getEventBus(): RunEventBus {
  return getOrCreateSingletons().eventBus;
}

export function getStorage(): ObjectStorage {
  return getOrCreateSingletons().storage;
}

export function getAgentGateway(): AgentGateway {
  return getOrCreateSingletons().gateway;
}

export function getEmbeddedWorker(): WorkerRuntime | null {
  return getOrCreateSingletons().workerRuntime;
}

export function triggerEmbeddedRun(runId: string): void {
  const worker = getEmbeddedWorker();
  if (!worker) return;
  queueMicrotask(() => {
    void worker.processRunById(runId).catch((err) => {
      logger.error({
        event: "embedded_worker.process_run_failed",
        runId,
        error: err,
      });
    });
  });
}

export function triggerEmbeddedAnswer(input: {
  runId: string;
  inputRequestId: string;
  answer: AgentAnswer;
  idempotencyKey: string;
}): void {
  const worker = getEmbeddedWorker();
  if (!worker) return;
  queueMicrotask(() => {
    void worker.submitAnswer(input).catch((err) => {
      logger.error({
        event: "embedded_worker.submit_answer_failed",
        runId: input.runId,
        error: err,
      });
    });
  });
}

export function triggerEmbeddedCancel(runId: string): void {
  const worker = getEmbeddedWorker();
  if (!worker) return;
  queueMicrotask(() => {
    void worker.cancelRun(runId).catch((err) => {
      logger.error({
        event: "embedded_worker.cancel_run_failed",
        runId,
        error: err,
      });
    });
  });
}
