import { describe, expect, it } from "vitest";
import type { AgentSnapshot } from "@repo/domain";
import { ContextBuilder } from "../context-builder.js";
import { FakeAgentGateway } from "../fake-gateway.js";
import { createAgentGatewayFromEnv } from "../factory.js";

describe("FakeAgentGateway", () => {
  const builder = new ContextBuilder();

  it("streams default image flow with monotonically increasing sequence numbers", async () => {
    const gateway = new FakeAgentGateway();
    const snapshots: AgentSnapshot[] = [];

    for await (const snap of gateway.start({
      runId: "run_1",
      conversationId: "conv_1",
      idempotencyKey: "idem_run_1",
      context: builder.build({ prompt: "A sunny mountain lake" }),
    })) {
      snapshots.push(snap);
    }

    expect(snapshots.map((s) => s.state)).toEqual([
      "submitted",
      "running",
      "completed",
    ]);
    expect(snapshots.map((s) => s.sequenceNumber)).toEqual([1, 2, 3]);

    const final = snapshots[snapshots.length - 1]!;
    expect(final.artifacts).toHaveLength(1);
    expect(final.artifacts[0]?.media_type).toBe("image");
    expect(final.artifacts[0]?.files?.[0]?.url).toMatch(
      /^data:image\/png;base64,/,
    );

    const cost = await gateway.costSummary({ conversationId: "conv_1" });
    expect(cost.totalCostNanoUsd).toBe(40_000_000);
    expect(cost.pricedRequestCount).toBe(1);
    expect(cost.unpricedRequestCount).toBe(0);
  });

  it("handles clarification -> approval -> video completion flow", async () => {
    const gateway = new FakeAgentGateway();
    const snapshots: AgentSnapshot[] = [];

    for await (const snap of gateway.start({
      runId: "run_vid",
      conversationId: "conv_vid",
      idempotencyKey: "idem_vid_1",
      context: builder.build({ prompt: "Create a video poster of a rocket" }),
    })) {
      snapshots.push(snap);
    }

    const clarifySnap = snapshots[snapshots.length - 1]!;
    expect(clarifySnap.state).toBe("waiting_for_input");
    expect(clarifySnap.pendingInputs).toHaveLength(1);
    expect(clarifySnap.pendingInputs[0]?.kind).toBe("clarification");

    const afterClarify = await gateway.answer({
      runId: "run_vid",
      conversationId: "conv_vid",
      falResponseId: clarifySnap.falResponseId!,
      inputRequestId: clarifySnap.pendingInputs[0]!.id,
      idempotencyKey: "idem_ans_1",
      answer: {
        kind: "answers",
        answers: [
          {
            question_id: "q_style",
            selected_option_ids: ["opt_cinematic"],
            text: "Dramatic launchpad smoke",
          },
        ],
      },
    });

    expect(afterClarify.state).toBe("waiting_for_input");
    expect(afterClarify.sequenceNumber).toBeGreaterThan(
      clarifySnap.sequenceNumber,
    );
    expect(afterClarify.pendingInputs[0]?.kind).toBe("approval");

    const afterApprove = await gateway.answer({
      runId: "run_vid",
      conversationId: "conv_vid",
      falResponseId: afterClarify.falResponseId!,
      inputRequestId: afterClarify.pendingInputs[0]!.id,
      idempotencyKey: "idem_ans_2",
      answer: {
        kind: "approval",
        decision: "approve",
      },
    });

    expect(afterApprove.state).toBe("running");

    const streamedAfterApprove: AgentSnapshot[] = [];
    for await (const snap of gateway.stream({
      runId: "run_vid",
      conversationId: "conv_vid",
      falResponseId: afterApprove.falResponseId!,
    })) {
      streamedAfterApprove.push(snap);
    }

    const completed = streamedAfterApprove[streamedAfterApprove.length - 1]!;
    expect(completed.state).toBe("completed");
    expect(completed.artifacts[0]?.media_type).toBe("video");
    expect(completed.artifacts[0]?.files?.[0]?.mime_type).toBe("video/mp4");
  });

  it("cancels cleanly when approval is rejected", async () => {
    const gateway = new FakeAgentGateway();
    let last!: AgentSnapshot;
    for await (const snap of gateway.start({
      runId: "run_rej",
      conversationId: "conv_rej",
      idempotencyKey: "idem_rej_1",
      context: builder.build({ prompt: "Make a poster with approve" }),
    })) {
      last = snap;
    }

    const approvalSnap = await gateway.answer({
      runId: "run_rej",
      conversationId: "conv_rej",
      falResponseId: last.falResponseId!,
      inputRequestId: last.pendingInputs[0]!.id,
      idempotencyKey: "idem_rej_ans_1",
      answer: {
        kind: "answers",
        answers: [{ question_id: "q_style", selected_option_ids: ["opt_minimal"] }],
      },
    });

    const rejected = await gateway.answer({
      runId: "run_rej",
      conversationId: "conv_rej",
      falResponseId: approvalSnap.falResponseId!,
      inputRequestId: approvalSnap.pendingInputs[0]!.id,
      idempotencyKey: "idem_rej_ans_2",
      answer: {
        kind: "approval",
        decision: "reject",
      },
    });

    expect(rejected.state).toBe("cancelled");
    expect(rejected.artifacts).toHaveLength(0);
  });

  it("fails with plain reason and partial cost when prompt contains fail", async () => {
    const gateway = new FakeAgentGateway();
    const snapshots: AgentSnapshot[] = [];

    for await (const snap of gateway.start({
      runId: "run_fail",
      conversationId: "conv_fail",
      idempotencyKey: "idem_fail_1",
      context: builder.build({ prompt: "Please fail this generation" }),
    })) {
      snapshots.push(snap);
    }

    const final = snapshots[snapshots.length - 1]!;
    expect(final.state).toBe("failed");
    expect(final.error?.message).toBeTruthy();
    expect(final.usage?.cost?.settled).toBe(0.01);

    const cost = await gateway.costSummary({ conversationId: "conv_fail" });
    expect(cost.totalCostNanoUsd).toBe(10_000_000);
  });

  it("supports explicit cancel() and edit metadata for parent artifacts", async () => {
    const gateway = new FakeAgentGateway();
    let last!: AgentSnapshot;
    for await (const snap of gateway.start({
      runId: "run_cancel",
      conversationId: "conv_cancel",
      idempotencyKey: "idem_cancel_1",
      context: builder.build({ prompt: "clarify before generating" }),
    })) {
      last = snap;
    }

    const cancelled = await gateway.cancel({
      runId: "run_cancel",
      conversationId: "conv_cancel",
      falResponseId: last.falResponseId!,
    });
    expect(cancelled.state).toBe("cancelled");

    let editFinal!: AgentSnapshot;
    for await (const snap of gateway.start({
      runId: "run_edit",
      conversationId: "conv_edit",
      idempotencyKey: "idem_edit_1",
      context: builder.build({
        prompt: "Change sky to golden hour",
        parentArtifact: { falArtifactId: "art_parent_1" },
      }),
    })) {
      editFinal = snap;
    }
    expect(editFinal.state).toBe("completed");
    expect(editFinal.artifacts[0]?.metadata).toEqual({
      synthetic: true,
      editedFrom: "art_parent_1",
    });
  });

  it("emits incomplete status with image artifact and error on partial prompt", async () => {
    const gateway = new FakeAgentGateway();
    const snapshots: AgentSnapshot[] = [];

    for await (const snap of gateway.start({
      runId: "run_partial",
      conversationId: "conv_partial",
      idempotencyKey: "idem_partial_1",
      context: builder.build({ prompt: "Generate a partial result" }),
    })) {
      snapshots.push(snap);
    }

    const final = snapshots[snapshots.length - 1]!;
    expect(final.state).toBe("incomplete");
    expect(final.status).toBe("incomplete");
    expect(final.artifacts).toHaveLength(1);
    expect(final.artifacts[0]?.media_type).toBe("image");
    expect(final.error?.code).toBe("PARTIAL_FAILURE");
    expect(final.usage?.cost?.settled).toBe(0.02);
  });

  it("blocks video prompt with GUEST_VIDEO_BLOCKED when allowVideo is false", async () => {
    const gateway = new FakeAgentGateway();
    const snapshots: AgentSnapshot[] = [];

    for await (const snap of gateway.start({
      runId: "run_guest_vid",
      conversationId: "conv_guest_vid",
      idempotencyKey: "idem_guest_vid_1",
      allowVideo: false,
      context: builder.build({
        prompt: "Animate this photo into a video clip",
        allowVideo: false,
      }),
    })) {
      snapshots.push(snap);
    }

    const final = snapshots[snapshots.length - 1]!;
    expect(final.state).toBe("failed");
    expect(final.error?.code).toBe("GUEST_VIDEO_BLOCKED");
    expect(final.error?.message).toContain("Video generation requires a free account");
    expect(final.usage?.cost?.settled).toBe(0);
  });

  it("selects FakeAgentGateway from env when AGENT_GATEWAY=fake or FAL_KEY is missing", () => {
    const gw1 = createAgentGatewayFromEnv({ mode: "fake" });
    expect(gw1.mode).toBe("fake");

    const gw2 = createAgentGatewayFromEnv({ mode: "", falKey: "", nodeEnv: "test" });
    expect(gw2.mode).toBe("fake");
  });
});
