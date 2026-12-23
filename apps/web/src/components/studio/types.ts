import type {
  AgentArtifact,
  AgentInputRequest,
  AgentSnapshot,
  ConversationResponse,
  CreateRunRequest,
  RunState,
  UsageSummaryResponse,
} from "@repo/domain";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  isAnonymous?: boolean;
}

export interface RunRecord {
  id: string;
  conversationId: string;
  userId: string;
  idempotencyKey: string;
  sequenceNumber: number;
  requestBody: CreateRunRequest;
  falResponseId: string | null;
  state: RunState;
  errorMessage: string | null;
  snapshot: AgentSnapshot | null;
  reservedNanoUsd: number;
  settledNanoUsd: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  runId: string | null;
  userId: string;
  role: "user" | "assistant" | "system";
  content: Record<string, unknown>;
  sequenceNumber: number;
  createdAt: string;
}

export interface ArtifactRecord {
  id: string;
  runId: string;
  conversationId: string;
  userId: string;
  parentArtifactId: string | null;
  falArtifactId: string;
  kind: "media" | "file" | "data" | "composition";
  mediaType: "image" | "video" | "audio" | "3d" | null;
  storageKey: string | null;
  sourceUrl: string | null;
  url?: string;
  mimeType: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface InputRequestRecord {
  id: string;
  runId: string;
  conversationId: string;
  userId: string;
  falInputRequestId: string;
  kind: "clarification" | "approval";
  status: "pending" | "answered" | "rejected" | "expired" | "cancelled";
  prompt: string;
  payload: AgentInputRequest;
  expiresAt: string | null;
  createdAt: string;
  answeredAt: string | null;
}

export interface ConversationDetail {
  conversation: ConversationResponse;
  messages: MessageRecord[];
  runs: RunRecord[];
  artifacts: ArtifactRecord[];
  inputRequests: InputRequestRecord[];
}

export interface UsageLedgerEntry {
  id: string;
  runId: string | null;
  conversationId: string | null;
  entryType: "reserve" | "settle" | "release" | "adjustment";
  reservedNanoUsd: number;
  settledNanoUsd: number;
  releasedNanoUsd: number;
  unpricedRequestCount: number;
  note: string | null;
  createdAt: string;
}

export type UsageSummary = UsageSummaryResponse & {
  entries?: UsageLedgerEntry[];
};

export interface SelectedArtifactItem {
  id: string;
  parentArtifactId: string | null;
  mediaType: "image" | "video" | "audio" | "3d" | null;
  mimeType: string | null;
  url: string;
  label: string;
  createdAt: string;
  versionNumber: number;
}

export function formatNanoUsd(nanoUsd: number): string {
  const usd = nanoUsd / 1_000_000_000;
  if (usd === 0) return "$0.00";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

export function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function resolveArtifactUrl(
  artifact: Pick<ArtifactRecord, "id" | "url" | "sourceUrl">,
): string {
  if (artifact.url) return artifact.url;
  return `/api/artifacts/${artifact.id}`;
}

export function resolveSnapshotArtifactUrl(
  artifact: AgentArtifact,
  persistedArtifacts: ArtifactRecord[],
): string | null {
  const persisted = persistedArtifacts.find(
    (item) => item.falArtifactId === artifact.id || item.id === artifact.id,
  );
  if (persisted) {
    return resolveArtifactUrl(persisted);
  }
  const primaryFile = artifact.files?.[0];
  return primaryFile?.url ?? null;
}
