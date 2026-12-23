import { z } from "zod";
import { RunStateSchema } from "./run-state.js";
import {
  AgentAnswerSchema,
  AgentArtifactSchema,
  AgentSnapshotSchema,
  DirectionControlsSchema,
} from "./snapshot.js";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MiB per ADR-002

export const ALLOWED_UPLOAD_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "video/mp4",
  "application/pdf",
] as const;

export const AllowedUploadMimeTypeSchema = z.enum(ALLOWED_UPLOAD_MIME_TYPES);

// --- Conversations ---

export const CreateConversationRequestSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  projectId: z.string().min(1).optional(),
});
export type CreateConversationRequest = z.infer<
  typeof CreateConversationRequestSchema
>;

export const ConversationResponseSchema = z.object({
  id: z.string(),
  userId: z.string(),
  projectId: z.string().nullable(),
  title: z.string().nullable(),
  falConversationId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ConversationResponse = z.infer<typeof ConversationResponseSchema>;

// --- Runs ---

export const CreateRunRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(10_000),
  idempotencyKey: z.string().trim().min(8).max(128),
  directionControls: DirectionControlsSchema.optional(),
  attachmentUrls: z.array(z.string().url()).max(10).optional(),
  parentArtifactId: z.string().min(1).optional(),
  entityIds: z.array(z.string().min(1)).max(20).optional(),
});
export type CreateRunRequest = z.infer<typeof CreateRunRequestSchema>;

export const CreateRunResponseSchema = z.object({
  runId: z.string(),
  conversationId: z.string(),
  state: RunStateSchema,
  sequenceNumber: z.number().int().nonnegative(),
  idempotencyKey: z.string(),
  createdAt: z.string(),
});
export type CreateRunResponse = z.infer<typeof CreateRunResponseSchema>;

// --- Run Events (SSE) ---

export const RunEventSchema = z.discriminatedUnion("event", [
  z.object({
    event: z.literal("run.snapshot"),
    data: AgentSnapshotSchema,
  }),
  z.object({
    event: z.literal("run.state"),
    data: z.object({
      runId: z.string(),
      state: RunStateSchema,
      sequenceNumber: z.number().int().nonnegative(),
      updatedAt: z.string(),
    }),
  }),
  z.object({
    event: z.literal("run.error"),
    data: z.object({
      runId: z.string(),
      code: z.string(),
      message: z.string(),
    }),
  }),
  z.object({
    event: z.literal("heartbeat"),
    data: z.object({
      timestamp: z.string(),
    }),
  }),
]);
export type RunEvent = z.infer<typeof RunEventSchema>;

// --- Answers (Clarification & Approval) ---

export const SubmitAnswerRequestSchema = z.object({
  inputRequestId: z.string().min(1),
  idempotencyKey: z.string().trim().min(8).max(128),
  answer: AgentAnswerSchema,
});
export type SubmitAnswerRequest = z.infer<typeof SubmitAnswerRequestSchema>;

export const SubmitAnswerResponseSchema = z.object({
  runId: z.string(),
  inputRequestId: z.string(),
  status: z.enum(["answered", "rejected"]),
  runState: RunStateSchema,
});
export type SubmitAnswerResponse = z.infer<typeof SubmitAnswerResponseSchema>;

// --- Cancel ---

export const CancelRunRequestSchema = z.object({
  reason: z.string().max(500).optional(),
});
export type CancelRunRequest = z.infer<typeof CancelRunRequestSchema>;

export const CancelRunResponseSchema = z.object({
  runId: z.string(),
  state: RunStateSchema,
  updatedAt: z.string(),
});
export type CancelRunResponse = z.infer<typeof CancelRunResponseSchema>;

// --- Uploads ---

export const UploadRequestMetaSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: AllowedUploadMimeTypeSchema,
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
});
export type UploadRequestMeta = z.infer<typeof UploadRequestMetaSchema>;

export const UploadResponseSchema = z.object({
  uploadId: z.string(),
  url: z.string().url(),
  mimeType: AllowedUploadMimeTypeSchema,
  sizeBytes: z.number().int().positive(),
});
export type UploadResponse = z.infer<typeof UploadResponseSchema>;

// --- Artifacts ---

export const ArtifactResponseSchema = z.object({
  id: z.string(),
  runId: z.string(),
  conversationId: z.string(),
  parentArtifactId: z.string().nullable(),
  falArtifactId: z.string(),
  kind: z.enum(["media", "file", "data", "composition"]),
  mediaType: z.enum(["image", "video", "audio", "3d"]).nullable(),
  storageKey: z.string().nullable(),
  url: z.string(),
  mimeType: z.string().nullable(),
  metadata: z.record(z.unknown()).nullable(),
  rawArtifact: AgentArtifactSchema.optional(),
  createdAt: z.string(),
});
export type ArtifactResponse = z.infer<typeof ArtifactResponseSchema>;

// --- World Entities ---

export const WorldEntityTypeSchema = z.enum([
  "character",
  "prop",
  "environment",
  "style",
  "scene",
]);
export type WorldEntityType = z.infer<typeof WorldEntityTypeSchema>;

export const CreateEntityRequestSchema = z.object({
  projectId: z.string().min(1).optional(),
  type: WorldEntityTypeSchema,
  name: z.string().trim().min(1).max(100),
  handle: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{2,40}$/, "Handle must be 2-40 lowercase alphanumeric or underscore characters"),
  description: z.string().trim().max(2000).optional(),
  referenceArtifactId: z.string().min(1).optional(),
  metadata: z.record(z.unknown()).optional(),
});
export type CreateEntityRequest = z.infer<typeof CreateEntityRequestSchema>;

export const WorldEntitySchema = z.object({
  id: z.string(),
  userId: z.string(),
  projectId: z.string().nullable(),
  type: WorldEntityTypeSchema,
  name: z.string(),
  handle: z.string(),
  description: z.string().nullable(),
  falLibraryId: z.string().nullable(),
  referenceArtifactId: z.string().nullable(),
  metadata: z.record(z.unknown()).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WorldEntity = z.infer<typeof WorldEntitySchema>;

export const ListEntitiesResponseSchema = z.object({
  entities: z.array(WorldEntitySchema),
});
export type ListEntitiesResponse = z.infer<typeof ListEntitiesResponseSchema>;

// --- Usage & Guest Trial ---

export const GuestTrialStatusSchema = z.object({
  attemptsUsed: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  successfulTrials: z.number().int().nonnegative(),
  maxSuccessful: z.number().int().positive(),
  canRun: z.boolean(),
});
export type GuestTrialStatus = z.infer<typeof GuestTrialStatusSchema>;

export interface GuestPolicyContext {
  isGuest?: boolean;
  allowVideo?: boolean;
}

export const UsageSummaryResponseSchema = z.object({
  userId: z.string(),
  budgetLimitNanoUsd: z.number().int().nonnegative(),
  reservedNanoUsd: z.number().int().nonnegative(),
  settledNanoUsd: z.number().int().nonnegative(),
  releasedNanoUsd: z.number().int().nonnegative(),
  remainingNanoUsd: z.number().int(),
  unpricedRequestCount: z.number().int().nonnegative(),
  isGuest: z.boolean().optional(),
  guestTrial: GuestTrialStatusSchema.optional(),
});
export type UsageSummaryResponse = z.infer<typeof UsageSummaryResponseSchema>;
