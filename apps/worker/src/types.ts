import type { AgentGateway } from "@repo/agent";
import type { AppDatabase, RunEventBus } from "@repo/db";
import type { AgentAnswer } from "@repo/domain";

export interface ArtifactStoragePutInput {
  key: string;
  body: Uint8Array;
  contentType: string;
}

export interface ArtifactStorage {
  putObject(input: ArtifactStoragePutInput): Promise<{ key: string }>;
}

export interface WorkerRuntimeConfig {
  db: AppDatabase;
  gateway: AgentGateway;
  storage: ArtifactStorage;
  eventBus: RunEventBus;
}

export interface SubmitAnswerInput {
  runId: string;
  inputRequestId: string;
  answer: AgentAnswer;
  idempotencyKey: string;
}

export interface WorkerRuntime {
  processRunById(runId: string): Promise<void>;
  submitAnswer(input: SubmitAnswerInput): Promise<void>;
  cancelRun(runId: string): Promise<void>;
  sweepStuckRuns(): Promise<string[]>;
}
