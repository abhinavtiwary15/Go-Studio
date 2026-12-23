import {
  isTerminalRunState,
  type AgentArtifact,
  type AgentInputRequest,
  type AgentOutputItem,
  type AgentSnapshot,
  type RunState,
} from "@repo/domain";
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

// Valid 1x1 PNG (transparent/indigo pixel) as base64 data URI for deterministic offline rendering
const FAKE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const FAKE_PNG_DATA_URL = `data:image/png;base64,${FAKE_PNG_BASE64}`;

// Minimal valid ftyp+moov MP4 header bytes as base64 data URI
const FAKE_MP4_BASE64 =
  "AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAAIZnJlZQAAAAhmcmVl";
const FAKE_MP4_DATA_URL = `data:video/mp4;base64,${FAKE_MP4_BASE64}`;

interface FakeRunRecord {
  runId: string;
  conversationId: string;
  falResponseId: string;
  falConversationId: string;
  promptText: string;
  parentArtifactId: string | null;
  scenario: "default" | "interactive" | "fail" | "partial" | "video_blocked";
  wantsVideo: boolean;
  stage:
    | "init"
    | "awaiting_clarification"
    | "awaiting_approval"
    | "approved_running"
    | "terminal";
  sequenceNumber: number;
  settledNanoUsd: number;
  snapshot: AgentSnapshot;
}

export interface FakeAgentGatewayOptions {
  stepDelayMs?: number;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Aborted"));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new Error("Aborted"));
      },
      { once: true },
    );
  });
}

function extractPromptAndParent(input: AgentStartInput): {
  promptText: string;
  parentArtifactId: string | null;
} {
  let promptText = "";
  let parentArtifactId: string | null = null;
  for (const part of input.context.content) {
    if (part.type === "input_text") {
      promptText = `${promptText} ${part.text}`.trim();
    } else if (part.type === "fal.input_artifact") {
      parentArtifactId = part.artifact_id;
    }
  }
  return { promptText, parentArtifactId };
}

function detectScenario(
  promptText: string,
  allowVideo = true,
): {
  scenario: "default" | "interactive" | "fail" | "partial" | "video_blocked";
  wantsVideo: boolean;
} {
  const lower = promptText.toLowerCase();
  const wantsVideo = /\b(video|animate|animated|animation|mp4|motion|clip)\b/.test(
    lower,
  );
  if (!allowVideo && wantsVideo) {
    return { scenario: "video_blocked", wantsVideo: true };
  }
  if (/\bpartial\b/.test(lower)) {
    return { scenario: "partial", wantsVideo: false };
  }
  if (/\b(fail|error)\b/.test(lower)) {
    return { scenario: "fail", wantsVideo: false };
  }
  if (/\b(approve|clarify|video|poster)\b/.test(lower)) {
    return { scenario: "interactive", wantsVideo };
  }
  return { scenario: "default", wantsVideo: false };
}

export class FakeAgentGateway implements AgentGateway {
  readonly mode = "fake" as const;
  private readonly stepDelayMs: number;
  private readonly runsByResponseId = new Map<string, FakeRunRecord>();
  private readonly responseIdsByConversation = new Map<string, string[]>();

  constructor(options?: FakeAgentGatewayOptions) {
    this.stepDelayMs = options?.stepDelayMs ?? 0;
  }

  async *start(
    input: AgentStartInput,
    options?: AgentGatewayOptions,
  ): AsyncIterable<AgentSnapshot> {
    const falResponseId = `fake_resp_${input.runId}`;
    const falConversationId =
      input.falConversationId ?? `fake_conv_${input.conversationId}`;

    if (!input.falConversationId && input.onFalConversationId) {
      await input.onFalConversationId(falConversationId);
    }

    const { promptText, parentArtifactId } = extractPromptAndParent(input);
    const allowVideo = input.allowVideo ?? input.context.allowVideo ?? true;
    const { scenario, wantsVideo } = detectScenario(promptText, allowVideo);

    const record: FakeRunRecord = {
      runId: input.runId,
      conversationId: input.conversationId,
      falResponseId,
      falConversationId,
      promptText,
      parentArtifactId,
      scenario,
      wantsVideo,
      stage: "init",
      sequenceNumber: 1,
      settledNanoUsd: 0,
      snapshot: this.buildSnapshot({
        runId: input.runId,
        conversationId: input.conversationId,
        falResponseId,
        sequenceNumber: 1,
        state: "submitted",
        phase: "queued",
        status: "queued",
        output: [],
        outputText: "",
        artifacts: [],
        pendingInputs: [],
        error: null,
        settledUsd: null,
      }),
    };

    this.runsByResponseId.set(falResponseId, record);
    const convRuns =
      this.responseIdsByConversation.get(input.conversationId) ?? [];
    if (!convRuns.includes(falResponseId)) {
      convRuns.push(falResponseId);
      this.responseIdsByConversation.set(input.conversationId, convRuns);
    }

    yield record.snapshot;
    await sleep(this.stepDelayMs, options?.signal);

    if (isTerminalRunState(record.snapshot.state)) return;

    // Running snapshot
    const runningMsg: AgentOutputItem = {
      id: `msg_${input.runId}_1`,
      type: "message",
      role: "assistant",
      status: "in_progress",
      content: [
        {
          type: "output_text",
          text:
            scenario === "interactive"
              ? "Analyzing your creative brief..."
              : parentArtifactId
                ? `Applying requested edits to artifact ${parentArtifactId}...`
                : "Generating your creative asset...",
          annotations: [],
        },
      ],
    };

    record.sequenceNumber += 1;
    record.snapshot = this.buildSnapshot({
      runId: input.runId,
      conversationId: input.conversationId,
      falResponseId,
      sequenceNumber: record.sequenceNumber,
      state: "running",
      phase: "running",
      status: "in_progress",
      output: [runningMsg],
      outputText:
        runningMsg.content[0]?.type === "output_text"
          ? runningMsg.content[0].text
          : "",
      artifacts: [],
      pendingInputs: [],
      error: null,
      settledUsd: null,
    });
    yield record.snapshot;
    await sleep(this.stepDelayMs, options?.signal);

    if (isTerminalRunState(record.snapshot.state)) return;

    if (scenario === "video_blocked") {
      record.stage = "terminal";
      record.settledNanoUsd = 0;
      record.sequenceNumber += 1;
      const blockedErr = {
        code: "GUEST_VIDEO_BLOCKED",
        message:
          "Video generation requires a free account. Sign up to animate photos.",
      };
      record.snapshot = this.buildSnapshot({
        runId: record.runId,
        conversationId: record.conversationId,
        falResponseId,
        sequenceNumber: record.sequenceNumber,
        state: "failed",
        phase: "finished",
        status: "failed",
        output: [
          {
            id: `msg_${record.runId}_video_blocked`,
            type: "message",
            role: "assistant",
            status: "incomplete",
            content: [
              {
                type: "output_text",
                text: blockedErr.message,
                annotations: [],
              },
            ],
          },
        ],
        outputText: blockedErr.message,
        artifacts: [],
        pendingInputs: [],
        error: blockedErr,
        settledUsd: 0,
      });
      yield record.snapshot;
      return;
    }

    if (scenario === "partial") {
      record.stage = "terminal";
      record.settledNanoUsd = 20_000_000; // $0.02 partial cost
      record.sequenceNumber += 1;

      const partialArtifact: AgentArtifact = {
        id: `art_${record.runId}_1`,
        type: "fal.artifact",
        kind: "media",
        media_type: "image",
        revision: 1,
        produced_by: `op_${record.runId}_primary`,
        files: [
          {
            role: "primary",
            url: FAKE_PNG_DATA_URL,
            mime_type: "image/png",
            url_expires_at: null,
          },
        ],
        metadata: { synthetic: true, partial: true },
      };

      const partialErr = {
        code: "PARTIAL_FAILURE",
        message:
          "Primary image succeeded, but secondary enhancement step failed.",
      };

      const partialMsg: AgentOutputItem = {
        id: `msg_${record.runId}_partial`,
        type: "message",
        role: "assistant",
        status: "incomplete",
        content: [
          {
            type: "output_text",
            text: partialErr.message,
            annotations: [],
          },
        ],
      };

      const failedOp: AgentOutputItem = {
        id: `op_${record.runId}_upscale`,
        type: "fal.operation",
        kind: "enhance",
        name: "Secondary enhancement",
        status: "failed",
        artifact_ids: [],
        error: partialErr,
      };

      record.snapshot = this.buildSnapshot({
        runId: record.runId,
        conversationId: record.conversationId,
        falResponseId,
        sequenceNumber: record.sequenceNumber,
        state: "incomplete",
        phase: "finished",
        status: "incomplete",
        output: [partialMsg, partialArtifact, failedOp],
        outputText: partialErr.message,
        artifacts: [partialArtifact],
        pendingInputs: [],
        error: partialErr,
        settledUsd: 0.02,
      });
      yield record.snapshot;
      return;
    }

    if (scenario === "fail") {
      record.stage = "terminal";
      record.settledNanoUsd = 10_000_000; // $0.01 partial cost
      record.sequenceNumber += 1;
      record.snapshot = this.buildSnapshot({
        runId: input.runId,
        conversationId: input.conversationId,
        falResponseId,
        sequenceNumber: record.sequenceNumber,
        state: "failed",
        phase: "finished",
        status: "failed",
        output: [
          {
            id: `msg_${input.runId}_fail`,
            type: "message",
            role: "assistant",
            status: "incomplete",
            content: [
              {
                type: "output_text",
                text: "Generation failed due to a simulated upstream error.",
                annotations: [],
              },
            ],
          },
        ],
        outputText: "Generation failed due to a simulated upstream error.",
        artifacts: [],
        pendingInputs: [],
        error: {
          code: "GENERATION_FAILED",
          message:
            "The generation step could not be completed. Please adjust your prompt and retry.",
        },
        settledUsd: 0.01,
      });
      yield record.snapshot;
      return;
    }

    if (scenario === "interactive") {
      const clarificationReq: AgentInputRequest = {
        id: `inreq_${input.runId}_clarify`,
        type: "fal.input_request",
        kind: "clarification",
        status: "pending",
        prompt: "Which visual direction would you prefer?",
        questions: [
          {
            id: "q_style",
            text: "Choose a style or describe your own:",
            multiple: false,
            allow_text: true,
            options: [
              {
                id: "opt_cinematic",
                label: "Cinematic studio lighting",
                description: "High contrast, dramatic rim light",
              },
              {
                id: "opt_minimal",
                label: "Clean editorial",
                description: "Soft diffused daylight, neutral backdrop",
              },
            ],
          },
        ],
      };

      record.stage = "awaiting_clarification";
      record.sequenceNumber += 1;
      record.snapshot = this.buildSnapshot({
        runId: input.runId,
        conversationId: input.conversationId,
        falResponseId,
        sequenceNumber: record.sequenceNumber,
        state: "waiting_for_input",
        phase: "waiting_for_input",
        status: "in_progress",
        output: [runningMsg, clarificationReq],
        outputText: "Waiting for your creative direction.",
        artifacts: [],
        pendingInputs: [clarificationReq],
        error: null,
        settledUsd: null,
      });
      yield record.snapshot;
      return;
    }

    // Default / edit completion
    yield this.completeRecord(record);
  }

  async observe(
    input: AgentObserveInput,
    _options?: AgentGatewayOptions,
  ): Promise<AgentSnapshot> {
    const record = this.runsByResponseId.get(input.falResponseId);
    if (!record) {
      throw new Error(`FakeAgentGateway: unknown falResponseId '${input.falResponseId}'`);
    }
    return record.snapshot;
  }

  async *stream(
    input: AgentObserveInput,
    options?: AgentGatewayOptions,
  ): AsyncIterable<AgentSnapshot> {
    const record = this.runsByResponseId.get(input.falResponseId);
    if (!record) {
      throw new Error(`FakeAgentGateway: unknown falResponseId '${input.falResponseId}'`);
    }

    yield record.snapshot;
    if (record.stage === "approved_running") {
      await sleep(this.stepDelayMs, options?.signal);
      if (!isTerminalRunState(record.snapshot.state)) {
        yield this.completeRecord(record);
      }
    }
  }

  async answer(
    input: AgentAnswerInput,
    _options?: AgentGatewayOptions,
  ): Promise<AgentSnapshot> {
    const record = this.runsByResponseId.get(input.falResponseId);
    if (!record) {
      throw new Error(`FakeAgentGateway: unknown falResponseId '${input.falResponseId}'`);
    }

    if (record.stage === "awaiting_clarification" && input.answer.kind === "answers") {
      const targetKind = record.wantsVideo ? "video" : "image";
      const approvalReq: AgentInputRequest = {
        id: `inreq_${record.runId}_approve`,
        type: "fal.input_request",
        kind: "approval",
        status: "pending",
        prompt: `Confirm ${targetKind} generation? Estimated cost is ~$0.04 USD.`,
        target: {
          item_id: `op_${record.runId}_gen`,
          revision: 1,
        },
        accepted_answers: ["approve", "reject"],
      };

      record.stage = "awaiting_approval";
      record.sequenceNumber += 1;
      record.snapshot = this.buildSnapshot({
        runId: record.runId,
        conversationId: record.conversationId,
        falResponseId: record.falResponseId,
        sequenceNumber: record.sequenceNumber,
        state: "waiting_for_input",
        phase: "waiting_for_input",
        status: "in_progress",
        output: [approvalReq],
        outputText: approvalReq.prompt,
        artifacts: [],
        pendingInputs: [approvalReq],
        error: null,
        settledUsd: null,
      });
      return record.snapshot;
    }

    if (record.stage === "awaiting_approval" && input.answer.kind === "approval") {
      if (input.answer.decision === "reject") {
        record.stage = "terminal";
        record.sequenceNumber += 1;
        record.snapshot = this.buildSnapshot({
          runId: record.runId,
          conversationId: record.conversationId,
          falResponseId: record.falResponseId,
          sequenceNumber: record.sequenceNumber,
          state: "cancelled",
          phase: "finished",
          status: "cancelled",
          output: [
            {
              id: `msg_${record.runId}_rejected`,
              type: "message",
              role: "assistant",
              status: "incomplete",
              content: [
                {
                  type: "output_text",
                  text: "Generation cancelled because approval was declined.",
                  annotations: [],
                },
              ],
            },
          ],
          outputText: "Generation cancelled because approval was declined.",
          artifacts: [],
          pendingInputs: [],
          error: null,
          settledUsd: 0,
        });
        return record.snapshot;
      }

      // Approved: transition to running; stream() will complete it
      record.stage = "approved_running";
      record.sequenceNumber += 1;
      record.snapshot = this.buildSnapshot({
        runId: record.runId,
        conversationId: record.conversationId,
        falResponseId: record.falResponseId,
        sequenceNumber: record.sequenceNumber,
        state: "running",
        phase: "running",
        status: "in_progress",
        output: [
          {
            id: `msg_${record.runId}_approved`,
            type: "message",
            role: "assistant",
            status: "in_progress",
            content: [
              {
                type: "output_text",
                text: "Approval received. Generating output...",
                annotations: [],
              },
            ],
          },
        ],
        outputText: "Approval received. Generating output...",
        artifacts: [],
        pendingInputs: [],
        error: null,
        settledUsd: null,
      });
      return record.snapshot;
    }

    return record.snapshot;
  }

  async cancel(
    input: AgentCancelInput,
    _options?: AgentGatewayOptions,
  ): Promise<AgentSnapshot> {
    const record = this.runsByResponseId.get(input.falResponseId);
    if (!record) {
      throw new Error(`FakeAgentGateway: unknown falResponseId '${input.falResponseId}'`);
    }
    if (isTerminalRunState(record.snapshot.state)) {
      return record.snapshot;
    }

    record.stage = "terminal";
    record.sequenceNumber += 1;
    record.snapshot = this.buildSnapshot({
      runId: record.runId,
      conversationId: record.conversationId,
      falResponseId: record.falResponseId,
      sequenceNumber: record.sequenceNumber,
      state: "cancelled",
      phase: "finished",
      status: "cancelled",
      output: [
        {
          id: `msg_${record.runId}_cancelled`,
          type: "message",
          role: "assistant",
          status: "incomplete",
          content: [
            {
              type: "output_text",
              text: "Run cancelled.",
              annotations: [],
            },
          ],
        },
      ],
      outputText: "Run cancelled.",
      artifacts: [],
      pendingInputs: [],
      error: null,
      settledUsd: record.settledNanoUsd / 1_000_000_000,
    });
    return record.snapshot;
  }

  async costSummary(
    input: AgentCostSummaryInput,
    _options?: AgentGatewayOptions,
  ): Promise<AgentCostSummary> {
    const responseIds =
      this.responseIdsByConversation.get(input.conversationId) ?? [];
    let totalCostNanoUsd = 0;
    let imageCount = 0;
    let videoCount = 0;
    let imageCost = 0;
    let videoCost = 0;
    let pricedRequestCount = 0;

    for (const respId of responseIds) {
      const rec = this.runsByResponseId.get(respId);
      if (!rec || rec.settledNanoUsd <= 0) continue;
      totalCostNanoUsd += rec.settledNanoUsd;
      pricedRequestCount += 1;
      if (rec.wantsVideo) {
        videoCount += 1;
        videoCost += rec.settledNanoUsd;
      } else {
        imageCount += 1;
        imageCost += rec.settledNanoUsd;
      }
    }

    return {
      totalCostNanoUsd,
      pricedRequestCount,
      unpricedRequestCount: 0,
      counts: {
        image: imageCount,
        video: videoCount,
        audio: 0,
        model3d: 0,
      },
      costsNanoUsd: {
        image: imageCost,
        video: videoCost,
        audio: 0,
        model3d: 0,
      },
    };
  }

  async uploadMedia(
    input: AgentMediaUploadInput,
    _options?: AgentGatewayOptions,
  ): Promise<{ url: string }> {
    const name = input.fileName ?? "upload.bin";
    return {
      url: `https://fake-storage.local/uploads/${encodeURIComponent(name)}`,
    };
  }

  private completeRecord(record: FakeRunRecord): AgentSnapshot {
    const isVideo = record.wantsVideo;
    const settledNanoUsd = isVideo ? 80_000_000 : 40_000_000;
    record.settledNanoUsd = settledNanoUsd;
    record.stage = "terminal";
    record.sequenceNumber += 1;

    const artifact: AgentArtifact = {
      id: `art_${record.runId}_1`,
      type: "fal.artifact",
      kind: "media",
      media_type: isVideo ? "video" : "image",
      revision: 1,
      produced_by: `op_${record.runId}_gen`,
      files: [
        {
          role: "primary",
          url: isVideo ? FAKE_MP4_DATA_URL : FAKE_PNG_DATA_URL,
          mime_type: isVideo ? "video/mp4" : "image/png",
          url_expires_at: null,
        },
      ],
      metadata: {
        synthetic: true,
        ...(record.parentArtifactId
          ? { editedFrom: record.parentArtifactId }
          : {}),
      },
    };

    const doneText = record.parentArtifactId
      ? `Completed edit based on ${record.parentArtifactId}.`
      : isVideo
        ? "Completed video generation."
        : "Completed image generation.";

    const msg: AgentOutputItem = {
      id: `msg_${record.runId}_done`,
      type: "message",
      role: "assistant",
      status: "completed",
      content: [
        {
          type: "output_text",
          text: doneText,
          annotations: [],
        },
      ],
    };

    record.snapshot = this.buildSnapshot({
      runId: record.runId,
      conversationId: record.conversationId,
      falResponseId: record.falResponseId,
      sequenceNumber: record.sequenceNumber,
      state: "completed",
      phase: "finished",
      status: "completed",
      output: [msg, artifact],
      outputText: doneText,
      artifacts: [artifact],
      pendingInputs: [],
      error: null,
      settledUsd: settledNanoUsd / 1_000_000_000,
    });

    return record.snapshot;
  }

  private buildSnapshot(params: {
    runId: string;
    conversationId: string;
    falResponseId: string;
    sequenceNumber: number;
    state: RunState;
    phase: AgentSnapshot["phase"];
    status: AgentSnapshot["status"];
    output: AgentOutputItem[];
    outputText: string;
    artifacts: AgentArtifact[];
    pendingInputs: AgentInputRequest[];
    error: AgentSnapshot["error"];
    settledUsd: number | null;
  }): AgentSnapshot {
    return {
      runId: params.runId,
      conversationId: params.conversationId,
      falResponseId: params.falResponseId,
      sequenceNumber: params.sequenceNumber,
      state: params.state,
      phase: params.phase,
      status: params.status,
      output: params.output,
      outputText: params.outputText,
      artifacts: params.artifacts,
      finalArtifacts: params.artifacts,
      pendingInputs: params.pendingInputs,
      error: params.error,
      usage:
        params.settledUsd !== null
          ? {
              cost: {
                currency: "USD",
                settled: params.settledUsd,
              },
            }
          : null,
      updatedAt: new Date().toISOString(),
    };
  }
}
