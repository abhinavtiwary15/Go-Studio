import {
  createFalClient,
  isAgentTerminal,
  type AgentAnswer as FalAgentAnswer,
  type AgentRequest,
  type AgentResponseView,
  type FalClient,
} from "@fal-ai/client";
import type { AgentSnapshot, RunState } from "@repo/domain";
import type {
  AgentAnswerInput,
  AgentCancelInput,
  AgentCostSummary,
  AgentCostSummaryInput,
  AgentGateway,
  AgentGatewayOptions,
  AgentMediaUploadInput,
  AgentObserveInput,
  AgentStartInput,
} from "./types.js";

export interface FalAgentGatewayConfig {
  apiKey: string;
  client?: FalClient;
  defaultModel?: string;
}

function mapResponseState(view: AgentResponseView): RunState {
  switch (view.status) {
    case "completed":
      return "completed";
    case "incomplete":
      return "incomplete";
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
    default:
      break;
  }

  switch (view.fal.phase) {
    case "waiting_for_input":
      return "waiting_for_input";
    case "cancelling":
      return "cancelling";
    case "queued":
      return "submitted";
    case "running":
    case "finished":
    default:
      return "running";
  }
}

function toAgentSnapshot(
  view: AgentResponseView,
  runId: string,
  conversationId: string,
): AgentSnapshot {
  return {
    runId,
    conversationId,
    falResponseId: view.id,
    sequenceNumber: view.fal.sequence_number,
    state: mapResponseState(view),
    phase: view.fal.phase,
    status: view.status,
    output: view.output as AgentSnapshot["output"],
    outputText: view.output_text,
    artifacts: view.artifacts as AgentSnapshot["artifacts"],
    finalArtifacts: view.final_artifacts as AgentSnapshot["finalArtifacts"],
    pendingInputs: view.pending_inputs as AgentSnapshot["pendingInputs"],
    activities: view.fal.activities as AgentSnapshot["activities"],
    activatedSkills: view.fal.activated_skills,
    error: view.error,
    usage: view.usage,
    updatedAt: new Date().toISOString(),
  };
}

export class FalAgentGateway implements AgentGateway {
  readonly mode = "fal" as const;
  private readonly client: FalClient;
  private readonly defaultModel?: string;

  constructor(config: FalAgentGatewayConfig) {
    if (!config.apiKey && !config.client) {
      throw new Error("FalAgentGateway requires a server-side FAL_KEY.");
    }
    this.client =
      config.client ?? createFalClient({ credentials: config.apiKey });
    this.defaultModel = config.defaultModel;
  }

  async *start(
    input: AgentStartInput,
    options?: AgentGatewayOptions,
  ): AsyncIterable<AgentSnapshot> {
    let falConversationId = input.falConversationId ?? undefined;
    if (!falConversationId) {
      const conv = await this.client.agent.conversations.create(
        { title: null },
        { signal: options?.signal, timeoutMs: options?.timeoutMs },
      );
      falConversationId = conv.id;
      await input.onFalConversationId?.(falConversationId);
    }

    const allowVideo = input.allowVideo ?? input.context.allowVideo ?? true;
    const overrides = input.context.generationSettingsOverrides
      ? {
          ...input.context.generationSettingsOverrides,
          ...(allowVideo
            ? {}
            : {
                reviewBeforeGenerating: true,
                preferences: input.context.generationSettingsOverrides.preferences
                  ? {
                      aspect_ratio:
                        input.context.generationSettingsOverrides.preferences
                          .aspect_ratio,
                      resolution:
                        input.context.generationSettingsOverrides.preferences
                          .resolution,
                    }
                  : undefined,
              }),
        }
      : allowVideo
        ? undefined
        : { reviewBeforeGenerating: true };

    const request: AgentRequest = {
      ...(input.model ?? this.defaultModel
        ? { model: input.model ?? this.defaultModel }
        : {}),
      conversation: falConversationId,
      input: [
        {
          role: "user",
          content: input.context.content,
        },
      ],
      ...(overrides || input.context.skills
        ? {
            fal: {
              ...(overrides
                ? {
                    generation_settings_overrides: overrides,
                  }
                : {}),
              ...(input.context.skills
                ? { skills: input.context.skills }
                : {}),
            },
          }
        : {}),
    };

    const created = await this.client.agent.responses.create(request, {
      idempotencyKey: input.idempotencyKey,
      signal: options?.signal,
      timeoutMs: options?.timeoutMs,
    });

    const initialSnapshot = toAgentSnapshot(
      created,
      input.runId,
      input.conversationId,
    );
    yield initialSnapshot;

    if (
      isAgentTerminal(created) ||
      created.fal.phase === "waiting_for_input"
    ) {
      return;
    }

    for await (const view of this.client.agent.responses.stream(created.id, {
      signal: options?.signal,
      timeoutMs: options?.timeoutMs,
    })) {
      yield toAgentSnapshot(view, input.runId, input.conversationId);
      if (isAgentTerminal(view) || view.fal.phase === "waiting_for_input") {
        break;
      }
    }
  }

  async observe(
    input: AgentObserveInput,
    options?: AgentGatewayOptions,
  ): Promise<AgentSnapshot> {
    const view = await this.client.agent.responses.retrieve(
      input.falResponseId,
      {
        signal: options?.signal,
        timeoutMs: options?.timeoutMs,
      },
    );
    return toAgentSnapshot(view, input.runId, input.conversationId);
  }

  async *stream(
    input: AgentObserveInput,
    options?: AgentGatewayOptions,
  ): AsyncIterable<AgentSnapshot> {
    for await (const view of this.client.agent.responses.stream(
      input.falResponseId,
      {
        signal: options?.signal,
        timeoutMs: options?.timeoutMs,
      },
    )) {
      yield toAgentSnapshot(view, input.runId, input.conversationId);
      if (isAgentTerminal(view) || view.fal.phase === "waiting_for_input") {
        break;
      }
    }
  }

  async answer(
    input: AgentAnswerInput,
    options?: AgentGatewayOptions,
  ): Promise<AgentSnapshot> {
    const maxAttempts = 3;
    let lastView: AgentResponseView | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      lastView = await this.client.agent.responses.answer(
        input.falResponseId,
        {
          input_request_id: input.inputRequestId,
          answer: input.answer as FalAgentAnswer,
        },
        {
          idempotencyKey: input.idempotencyKey,
          signal: options?.signal,
          timeoutMs: options?.timeoutMs,
        },
      );

      if (
        !lastView.fal.pending_submission ||
        lastView.fal.pending_submission.action !== "retry_input" ||
        attempt === maxAttempts
      ) {
        break;
      }

      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }

    if (!lastView) {
      throw new Error("FalAgentGateway.answer received no response.");
    }

    return toAgentSnapshot(lastView, input.runId, input.conversationId);
  }

  async cancel(
    input: AgentCancelInput,
    options?: AgentGatewayOptions,
  ): Promise<AgentSnapshot> {
    const view = await this.client.agent.responses.cancel(input.falResponseId, {
      signal: options?.signal,
      timeoutMs: options?.timeoutMs,
    });
    return toAgentSnapshot(view, input.runId, input.conversationId);
  }

  async costSummary(
    input: AgentCostSummaryInput,
    options?: AgentGatewayOptions,
  ): Promise<AgentCostSummary> {
    const falConversationId = input.falConversationId;
    if (!falConversationId) {
      return {
        totalCostNanoUsd: 0,
        pricedRequestCount: 0,
        unpricedRequestCount: 0,
        counts: { image: 0, video: 0, audio: 0, model3d: 0 },
        costsNanoUsd: { image: 0, video: 0, audio: 0, model3d: 0 },
      };
    }

    const summary = await this.client.agent.conversations.generationSummary(
      falConversationId,
      {
        signal: options?.signal,
        timeoutMs: options?.timeoutMs,
      },
    );

    return {
      totalCostNanoUsd: summary.totalCostNanoUsd,
      pricedRequestCount: summary.pricedRequestCount,
      unpricedRequestCount: summary.unpricedRequestCount,
      counts: summary.counts,
      costsNanoUsd: summary.costsNanoUsd,
    };
  }

  async uploadMedia(
    input: AgentMediaUploadInput,
  ): Promise<{ url: string }> {
    const blob =
      input.data instanceof Blob
        ? input.data
        : new Blob([Uint8Array.from(input.data)], { type: input.mimeType });
    const url = await this.client.storage.upload(blob);
    return { url };
  }
}
