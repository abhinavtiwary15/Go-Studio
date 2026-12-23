import type {
  AgentAnswer,
  AgentSnapshot,
  DirectionControls,
  WorldEntity,
} from "@repo/domain";

export type AgentInputPart =
  | {
      type: "input_text";
      text: string;
    }
  | {
      type: "input_image";
      image_url: string;
    }
  | {
      type: "input_file";
      file_url: string;
      mime_type?: string;
    }
  | {
      type: "fal.input_artifact";
      artifact_id: string;
      revision?: 1;
    };

export interface AgentGenerationSettingsOverrides {
  preferences?: {
    aspect_ratio?: DirectionControls["aspectRatio"];
    resolution?: DirectionControls["resolution"];
    duration?: number;
    generate_audio?: boolean;
  };
  reviewBeforeGenerating?: boolean;
}

export interface ContextBuildEntity {
  id: string;
  handle: string;
  name: string;
  type: WorldEntity["type"];
  description?: string | null;
  falLibraryId?: string | null;
}

export interface ContextBuildAttachment {
  url: string;
  mimeType?: string | null;
}

export interface ContextBuildParentArtifact {
  id?: string;
  falArtifactId: string;
  mediaType?: string | null;
  sourceUrl?: string | null;
}

export interface ContextBuildInput {
  prompt: string;
  directionControls?: DirectionControls;
  entities?: ContextBuildEntity[];
  attachments?: ContextBuildAttachment[];
  attachmentUrls?: string[];
  parentArtifact?: ContextBuildParentArtifact | null;
  allowVideo?: boolean;
}

export interface BuiltAgentContext {
  content: AgentInputPart[];
  generationSettingsOverrides?: AgentGenerationSettingsOverrides;
  skills?: string[];
  referencedEntityHandles: string[];
  allowVideo: boolean;
}

export interface AgentGatewayOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  idempotencyKey?: string;
}

export interface AgentStartInput {
  runId: string;
  conversationId: string;
  falConversationId?: string | null;
  idempotencyKey: string;
  context: BuiltAgentContext;
  allowVideo?: boolean;
  model?: string;
  onFalConversationId?: (falConversationId: string) => Promise<void> | void;
}

export interface AgentObserveInput {
  runId: string;
  conversationId: string;
  falResponseId: string;
  falConversationId?: string | null;
}

export interface AgentAnswerInput {
  runId: string;
  conversationId: string;
  falResponseId: string;
  falConversationId?: string | null;
  inputRequestId: string;
  answer: AgentAnswer;
  idempotencyKey: string;
}

export interface AgentCancelInput {
  runId: string;
  conversationId: string;
  falResponseId: string;
  falConversationId?: string | null;
}

export interface AgentCostSummaryInput {
  conversationId: string;
  falConversationId?: string | null;
}

export interface AgentCostSummary {
  totalCostNanoUsd: number;
  pricedRequestCount: number;
  unpricedRequestCount: number;
  counts: {
    image: number;
    video: number;
    audio: number;
    model3d: number;
  };
  costsNanoUsd: {
    image: number;
    video: number;
    audio: number;
    model3d: number;
  };
}

export interface AgentMediaUploadInput {
  data: Uint8Array | Blob;
  mimeType: string;
  fileName?: string;
}

export interface AgentGateway {
  readonly mode: "fake" | "fal";
  start(
    input: AgentStartInput,
    options?: AgentGatewayOptions,
  ): AsyncIterable<AgentSnapshot>;
  observe(
    input: AgentObserveInput,
    options?: AgentGatewayOptions,
  ): Promise<AgentSnapshot>;
  stream(
    input: AgentObserveInput,
    options?: AgentGatewayOptions,
  ): AsyncIterable<AgentSnapshot>;
  answer(
    input: AgentAnswerInput,
    options?: AgentGatewayOptions,
  ): Promise<AgentSnapshot>;
  cancel(
    input: AgentCancelInput,
    options?: AgentGatewayOptions,
  ): Promise<AgentSnapshot>;
  costSummary(
    input: AgentCostSummaryInput,
    options?: AgentGatewayOptions,
  ): Promise<AgentCostSummary>;
  uploadMedia(
    input: AgentMediaUploadInput,
    options?: AgentGatewayOptions,
  ): Promise<{ url: string }>;
}
