import { describe, expect, it } from "vitest";
import {
  AgentInputRequestSchema,
  AgentSnapshotSchema,
  CreateEntityRequestSchema,
  CreateRunRequestSchema,
  MAX_UPLOAD_BYTES,
  SubmitAnswerRequestSchema,
  UploadRequestMetaSchema,
} from "../index.js";

describe("domain API & snapshot schemas", () => {
  it("validates CreateRunRequest with directionControls", () => {
    const parsed = CreateRunRequestSchema.parse({
      prompt: "Studio product shot of a ceramic mug",
      idempotencyKey: "run-idem-12345678",
      directionControls: {
        aspectRatio: "16:9",
        resolution: "1080p",
        reviewBeforeGenerating: true,
      },
    });
    expect(parsed.directionControls?.aspectRatio).toBe("16:9");
  });

  it("rejects CreateRunRequest with empty prompt or short idempotencyKey", () => {
    expect(() =>
      CreateRunRequestSchema.parse({
        prompt: "   ",
        idempotencyKey: "short",
      }),
    ).toThrow();
  });

  it("validates clarification and approval AgentInputRequest without price field", () => {
    const clarification = AgentInputRequestSchema.parse({
      id: "req_1",
      type: "fal.input_request",
      status: "pending",
      prompt: "Which aspect ratio do you prefer?",
      kind: "clarification",
      questions: [
        {
          id: "q1",
          text: "Aspect ratio",
          multiple: false,
          options: [{ id: "16:9", label: "Widescreen 16:9" }],
          allow_text: true,
        },
      ],
    });
    expect(clarification.kind).toBe("clarification");

    const approval = AgentInputRequestSchema.parse({
      id: "req_2",
      type: "fal.input_request",
      status: "pending",
      prompt: "Generate 5s 1080p video?",
      kind: "approval",
      target: { item_id: "op_1", revision: 1 },
      accepted_answers: ["approve", "reject"],
    });
    expect(approval.kind).toBe("approval");
  });

  it("validates SubmitAnswerRequest for both answers and approval", () => {
    const ans = SubmitAnswerRequestSchema.parse({
      inputRequestId: "req_1",
      idempotencyKey: "ans-idem-12345678",
      answer: {
        kind: "approval",
        decision: "approve",
      },
    });
    expect(ans.answer.kind).toBe("approval");
  });

  it("enforces upload size limit and MIME allowlist", () => {
    expect(() =>
      UploadRequestMetaSchema.parse({
        fileName: "huge.png",
        mimeType: "image/png",
        sizeBytes: MAX_UPLOAD_BYTES + 1,
      }),
    ).toThrow();

    expect(() =>
      UploadRequestMetaSchema.parse({
        fileName: "script.exe",
        mimeType: "application/x-msdownload",
        sizeBytes: 1024,
      }),
    ).toThrow();
  });

  it("validates WorldEntity handle format", () => {
    const entity = CreateEntityRequestSchema.parse({
      type: "character",
      name: "Mina the Fox",
      handle: "mina_fox",
    });
    expect(entity.handle).toBe("mina_fox");

    expect(() =>
      CreateEntityRequestSchema.parse({
        type: "character",
        name: "Bad Handle",
        handle: "Mina Fox!",
      }),
    ).toThrow();
  });

  it("validates AgentSnapshot", () => {
    const snapshot = AgentSnapshotSchema.parse({
      runId: "run_1",
      conversationId: "conv_1",
      falResponseId: "resp_1",
      sequenceNumber: 3,
      state: "running",
      phase: "running",
      status: "in_progress",
      output: [],
      outputText: "",
      artifacts: [],
      finalArtifacts: [],
      pendingInputs: [],
      error: null,
      usage: null,
      updatedAt: new Date().toISOString(),
    });
    expect(snapshot.sequenceNumber).toBe(3);
  });
});
