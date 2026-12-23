import { z } from "zod";
import { RunStateSchema } from "./run-state.js";

export const AgentStatusSchema = z.enum([
  "queued",
  "in_progress",
  "completed",
  "incomplete",
  "failed",
  "cancelled",
]);
export type AgentStatus = z.infer<typeof AgentStatusSchema>;

export const AgentPhaseSchema = z.enum([
  "queued",
  "running",
  "waiting_for_input",
  "cancelling",
  "finished",
]);
export type AgentPhase = z.infer<typeof AgentPhaseSchema>;

export const AgentFailureSchema = z.object({
  code: z.string(),
  message: z.string(),
});
export type AgentFailure = z.infer<typeof AgentFailureSchema>;

export const AgentTextSchema = z.object({
  type: z.literal("output_text"),
  text: z.string(),
  annotations: z.array(z.unknown()).default([]),
});
export type AgentText = z.infer<typeof AgentTextSchema>;

export const AgentBlockSchema = z.object({
  type: z.literal("fal.block"),
  id: z.string(),
  kind: z.string(),
  revision: z.number().int(),
  fallback_text: z.string(),
  data: z.unknown(),
});
export type AgentBlock = z.infer<typeof AgentBlockSchema>;

export const AgentMessageSchema = z.object({
  id: z.string(),
  type: z.literal("message"),
  role: z.literal("assistant"),
  status: z.enum(["in_progress", "completed", "incomplete"]),
  content: z.array(z.union([AgentTextSchema, AgentBlockSchema])),
});
export type AgentMessage = z.infer<typeof AgentMessageSchema>;

export const AgentOperationSchema = z.object({
  id: z.string(),
  type: z.literal("fal.operation"),
  kind: z.string(),
  name: z.string(),
  status: z.enum(["queued", "in_progress", "completed", "failed", "cancelled"]),
  parent_id: z.string().optional(),
  revision: z.number().int().optional(),
  capabilities: z.array(z.enum(["rename", "move_after"])).optional(),
  artifact_ids: z.array(z.string()),
  error: AgentFailureSchema.nullable(),
  progress: z
    .object({
      completed: z.number(),
      total: z.number().optional(),
      message: z.string().optional(),
    })
    .optional(),
});
export type AgentOperation = z.infer<typeof AgentOperationSchema>;

export const AgentArtifactFileSchema = z.object({
  role: z.string(),
  url: z.string(),
  mime_type: z.string(),
  url_expires_at: z.string().nullable().optional(),
});
export type AgentArtifactFile = z.infer<typeof AgentArtifactFileSchema>;

export const AgentArtifactSchema = z.object({
  id: z.string(),
  type: z.literal("fal.artifact"),
  kind: z.enum(["media", "file", "data", "composition"]),
  media_type: z.enum(["image", "video", "audio", "3d"]).optional(),
  revision: z.number().int().default(1),
  produced_by: z.string().optional(),
  files: z.array(AgentArtifactFileSchema).optional(),
  data: z.unknown().optional(),
  metadata: z.record(z.unknown()).optional(),
});
export type AgentArtifact = z.infer<typeof AgentArtifactSchema>;

export const AgentQuestionOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string().optional(),
});

export const AgentQuestionSchema = z.object({
  id: z.string(),
  text: z.string(),
  multiple: z.boolean(),
  options: z.array(AgentQuestionOptionSchema),
  allow_text: z.boolean(),
});
export type AgentQuestion = z.infer<typeof AgentQuestionSchema>;

const InputRequestBaseSchema = z.object({
  id: z.string(),
  type: z.literal("fal.input_request"),
  status: z.enum(["pending", "answered", "rejected", "expired", "cancelled"]),
  prompt: z.string(),
  expires_at: z.string().optional(),
});

export const AgentClarificationInputRequestSchema = InputRequestBaseSchema.extend({
  kind: z.literal("clarification"),
  questions: z.array(AgentQuestionSchema),
});

export const AgentApprovalInputRequestSchema = InputRequestBaseSchema.extend({
  kind: z.literal("approval"),
  target: z.object({
    item_id: z.string(),
    revision: z.number().int(),
  }),
  accepted_answers: z.array(z.enum(["approve", "reject"])),
});

/**
 * Matches ADR-002: AgentInputRequest has no structured price/cost field.
 */
export const AgentInputRequestSchema = z.discriminatedUnion("kind", [
  AgentClarificationInputRequestSchema,
  AgentApprovalInputRequestSchema,
]);
export type AgentInputRequest = z.infer<typeof AgentInputRequestSchema>;

export const AgentAnswerSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("answers"),
    answers: z.array(
      z.object({
        question_id: z.string().min(1),
        selected_option_ids: z.array(z.string()),
        text: z.string().optional(),
      }),
    ),
  }),
  z.object({
    kind: z.literal("approval"),
    decision: z.enum(["approve", "reject"]),
  }),
]);
export type AgentAnswer = z.infer<typeof AgentAnswerSchema>;

export const AgentOutputItemSchema = z.union([
  AgentMessageSchema,
  AgentOperationSchema,
  AgentArtifactSchema,
  AgentInputRequestSchema,
]);
export type AgentOutputItem = z.infer<typeof AgentOutputItemSchema>;

export const AgentActivitySchema = z.intersection(
  z.object({
    id: z.string(),
    turn_id: z.string(),
    label: z.string(),
    status: z.enum(["running", "completed"]),
    started_at: z.number(),
    ended_at: z.number().optional(),
    duration_ms: z.number().optional(),
  }),
  z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("tool"),
      node: z.string(),
      name: z.string().optional(),
      arguments: z.unknown().optional(),
      output: z.unknown().optional(),
    }),
    z.object({
      kind: z.literal("reasoning"),
      content: z.string(),
    }),
  ]),
);
export type AgentActivity = z.infer<typeof AgentActivitySchema>;

export const AgentUsageSchema = z
  .object({
    input_tokens: z.number().int().optional(),
    output_tokens: z.number().int().optional(),
    cost: z
      .object({
        currency: z.literal("USD"),
        estimated: z.number().nullable().optional(),
        reserved: z.number().nullable().optional(),
        settled: z.number().nullable().optional(),
      })
      .optional(),
  })
  .nullable();
export type AgentUsage = z.infer<typeof AgentUsageSchema>;

export const DirectionControlsSchema = z.object({
  aspectRatio: z
    .enum(["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9"])
    .optional(),
  resolution: z.enum(["720p", "1080p", "2K", "4K"]).optional(),
  duration: z.number().int().min(1).max(60).optional(),
  generateAudio: z.boolean().optional(),
  style: z.string().max(120).optional(),
  camera: z.string().max(120).optional(),
  lighting: z.string().max(120).optional(),
  skill: z.string().max(120).optional(),
  reviewBeforeGenerating: z.boolean().optional(),
});
export type DirectionControls = z.infer<typeof DirectionControlsSchema>;

export const AgentSnapshotSchema = z.object({
  runId: z.string(),
  conversationId: z.string(),
  falResponseId: z.string().nullable(),
  sequenceNumber: z.number().int().nonnegative(),
  state: RunStateSchema,
  phase: AgentPhaseSchema,
  status: AgentStatusSchema,
  output: z.array(AgentOutputItemSchema),
  outputText: z.string(),
  artifacts: z.array(AgentArtifactSchema),
  finalArtifacts: z.array(AgentArtifactSchema),
  pendingInputs: z.array(AgentInputRequestSchema),
  activities: z.array(AgentActivitySchema).optional(),
  activatedSkills: z.array(z.string()).optional(),
  error: AgentFailureSchema.nullable(),
  usage: AgentUsageSchema,
  updatedAt: z.string(),
});
export type AgentSnapshot = z.infer<typeof AgentSnapshotSchema>;
