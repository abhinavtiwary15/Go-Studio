import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeAgentGateway } from "@repo/agent";
import {
  conversations,
  createDb,
  ensureSchema,
  guestTrials,
  InMemoryRunEventBus,
  runs,
  users,
  type DbHandle,
} from "@repo/db";
import type { AgentSnapshot, RunEvent } from "@repo/domain";
import { InMemoryArtifactStorage } from "../storage.js";
import { createWorkerRuntime } from "../runtime.js";

describe("WorkerRuntime (PGlite memory:// + FakeAgentGateway)", () => {
  let dbHandle: DbHandle;
  let eventBus: InMemoryRunEventBus;
  let storage: InMemoryArtifactStorage;
  let gateway: FakeAgentGateway;

  beforeEach(async () => {
    dbHandle = createDb("memory://");
    await ensureSchema(dbHandle);
    eventBus = new InMemoryRunEventBus();
    storage = new InMemoryArtifactStorage();
    gateway = new FakeAgentGateway();

    await dbHandle.db.insert(users).values({
      id: "user_1",
      name: "Test Creator",
      email: "creator@example.com",
    });

    await dbHandle.db.insert(conversations).values({
      id: "conv_1",
      userId: "user_1",
      title: "Studio Session",
    });
  });

  afterEach(async () => {
    await eventBus.close();
    await dbHandle.close();
  });

  it("executes default image run lifecycle, copies artifact to storage, publishes events, and settles ledger", async () => {
    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway,
      storage,
      eventBus,
    });

    const receivedEvents: RunEvent[] = [];
    const unsubscribe = await eventBus.subscribe("run:run_img_1", (payload) => {
      receivedEvents.push(payload as RunEvent);
    });

    await dbHandle.db.insert(runs).values({
      id: "run_img_1",
      conversationId: "conv_1",
      userId: "user_1",
      idempotencyKey: "idem_img_1",
      state: "created",
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "A minimalist ceramic vase on linen",
        idempotencyKey: "idem_img_1",
      },
    });

    await runtime.processRunById("run_img_1");
    await unsubscribe();

    const run = await dbHandle.db.query.runs.findFirst({
      where: (r, { eq }) => eq(r.id, "run_img_1"),
    });

    expect(run?.state).toBe("completed");
    expect(run?.falResponseId).toBe("fake_resp_run_img_1");
    expect(run?.sequenceNumber).toBe(3);
    expect(run?.settledNanoUsd).toBe(40_000_000);

    const artRows = await dbHandle.db.query.artifacts.findMany({
      where: (a, { eq }) => eq(a.runId, "run_img_1"),
    });

    expect(artRows).toHaveLength(1);
    expect(artRows[0]?.mediaType).toBe("image");
    expect(artRows[0]?.storageKey).toBeTruthy();
    expect(storage.objects.has(artRows[0]!.storageKey!)).toBe(true);

    const msgRows = await dbHandle.db.query.messages.findMany({
      where: (m, { eq }) => eq(m.runId, "run_img_1"),
    });
    expect(msgRows).toHaveLength(1);
    expect(msgRows[0]?.role).toBe("assistant");

    const ledgerRows = await dbHandle.db.query.usageLedger.findMany({
      where: (l, { eq }) => eq(l.runId, "run_img_1"),
    });
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]?.settledNanoUsd).toBe(40_000_000);
    expect(ledgerRows[0]?.releasedNanoUsd).toBe(460_000_000);
    expect(ledgerRows[0]?.unpricedRequestCount).toBe(0);

    expect(receivedEvents.map((e) => e.event)).toEqual([
      "run.snapshot",
      "run.snapshot",
      "run.snapshot",
    ]);
  });

  it("handles clarification -> approval -> video completion flow", async () => {
    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway,
      storage,
      eventBus,
    });

    await dbHandle.db.insert(runs).values({
      id: "run_vid_1",
      conversationId: "conv_1",
      userId: "user_1",
      idempotencyKey: "idem_vid_1",
      state: "created",
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "Create a product launch video",
        idempotencyKey: "idem_vid_1",
      },
    });

    await runtime.processRunById("run_vid_1");

    const waiting1 = await dbHandle.db.query.runs.findFirst({
      where: (r, { eq }) => eq(r.id, "run_vid_1"),
    });
    expect(waiting1?.state).toBe("waiting_for_input");

    const reqs1 = await dbHandle.db.query.inputRequests.findMany({
      where: (ir, { eq }) => eq(ir.runId, "run_vid_1"),
    });
    expect(reqs1).toHaveLength(1);
    expect(reqs1[0]?.kind).toBe("clarification");

    await runtime.submitAnswer({
      runId: "run_vid_1",
      inputRequestId: reqs1[0]!.id,
      idempotencyKey: "idem_ans_clarify",
      answer: {
        kind: "answers",
        answers: [
          {
            question_id: "q_style",
            selected_option_ids: ["opt_cinematic"],
          },
        ],
      },
    });

    const reqs2 = await dbHandle.db.query.inputRequests.findMany({
      where: (ir, { eq }) => eq(ir.runId, "run_vid_1"),
    });
    const approvalReq = reqs2.find((r) => r.kind === "approval");
    expect(approvalReq).toBeDefined();
    expect(approvalReq?.status).toBe("pending");

    await runtime.submitAnswer({
      runId: "run_vid_1",
      inputRequestId: approvalReq!.id,
      idempotencyKey: "idem_ans_approve",
      answer: {
        kind: "approval",
        decision: "approve",
      },
    });

    const completed = await dbHandle.db.query.runs.findFirst({
      where: (r, { eq }) => eq(r.id, "run_vid_1"),
    });
    expect(completed?.state).toBe("completed");
    expect(completed?.settledNanoUsd).toBe(80_000_000);

    const artRows = await dbHandle.db.query.artifacts.findMany({
      where: (a, { eq }) => eq(a.runId, "run_vid_1"),
    });
    expect(artRows[0]?.mediaType).toBe("video");
    expect(artRows[0]?.mimeType).toBe("video/mp4");
  });

  it("handles failure with plain error message and partial cost settlement", async () => {
    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway,
      storage,
      eventBus,
    });

    await dbHandle.db.insert(runs).values({
      id: "run_fail_1",
      conversationId: "conv_1",
      userId: "user_1",
      idempotencyKey: "idem_fail_1",
      state: "created",
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "Please fail this run",
        idempotencyKey: "idem_fail_1",
      },
    });

    await runtime.processRunById("run_fail_1");

    const failed = await dbHandle.db.query.runs.findFirst({
      where: (r, { eq }) => eq(r.id, "run_fail_1"),
    });
    expect(failed?.state).toBe("failed");
    expect(failed?.errorMessage).toBeTruthy();
    expect(failed?.settledNanoUsd).toBe(10_000_000);
  });

  it("preserves parentArtifactId on edit runs and sweeps stuck runs", async () => {
    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway,
      storage,
      eventBus,
    });

    await dbHandle.db.insert(runs).values({
      id: "run_parent_1",
      conversationId: "conv_1",
      userId: "user_1",
      idempotencyKey: "idem_parent_1",
      state: "created",
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "Initial studio photo",
        idempotencyKey: "idem_parent_1",
      },
    });
    await runtime.processRunById("run_parent_1");

    const parentArt = await dbHandle.db.query.artifacts.findFirst({
      where: (a, { eq }) => eq(a.runId, "run_parent_1"),
    });
    expect(parentArt).toBeDefined();

    // Insert child edit run in 'created' state without calling processRunById directly
    await dbHandle.db.insert(runs).values({
      id: "run_edit_1",
      conversationId: "conv_1",
      userId: "user_1",
      idempotencyKey: "idem_edit_1",
      state: "created",
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "Warm golden hour lighting",
        idempotencyKey: "idem_edit_1",
        parentArtifactId: parentArt!.id,
      },
    });

    const swept = await runtime.sweepStuckRuns();
    expect(swept).toContain("run_edit_1");

    const childArt = await dbHandle.db.query.artifacts.findFirst({
      where: (a, { eq }) => eq(a.runId, "run_edit_1"),
    });
    expect(childArt?.parentArtifactId).toBe(parentArt!.id);

    // Second run cost diff should be 40_000_000 (not 80_000_000)
    const editRun = await dbHandle.db.query.runs.findFirst({
      where: (r, { eq }) => eq(r.id, "run_edit_1"),
    });
    expect(editRun?.settledNanoUsd).toBe(40_000_000);
  });

  it("blocks gateway.start and releases reservation when AGENT_KILL_SWITCH=true", async () => {
    const prevKillSwitch = process.env.AGENT_KILL_SWITCH;
    process.env.AGENT_KILL_SWITCH = "true";

    let gatewayStartCalled = false;
    const guardedGateway = new Proxy(gateway, {
      get(target, prop, receiver) {
        if (prop === "start") {
          return () => {
            gatewayStartCalled = true;
            throw new Error("gateway.start must not be called when kill switch is active");
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    try {
      const runtime = createWorkerRuntime({
        db: dbHandle.db,
        gateway: guardedGateway,
        storage,
        eventBus,
      });

      await dbHandle.db.insert(runs).values({
        id: "run_kill_1",
        conversationId: "conv_1",
        userId: "user_1",
        idempotencyKey: "idem_kill_1",
        state: "created",
        reservedNanoUsd: 500_000_000,
        requestBody: {
          prompt: "Should be blocked by kill switch",
          idempotencyKey: "idem_kill_1",
        },
      });

      await runtime.processRunById("run_kill_1");

      expect(gatewayStartCalled).toBe(false);

      const failedRun = await dbHandle.db.query.runs.findFirst({
        where: (r, { eq }) => eq(r.id, "run_kill_1"),
      });
      expect(failedRun?.state).toBe("failed");
      expect(failedRun?.errorMessage).toBe(
        "Generation is temporarily paused by administrator",
      );

      const ledgerRows = await dbHandle.db.query.usageLedger.findMany({
        where: (l, { eq }) => eq(l.runId, "run_kill_1"),
      });
      expect(ledgerRows).toHaveLength(1);
      expect(ledgerRows[0]?.entryType).toBe("release");
      expect(ledgerRows[0]?.releasedNanoUsd).toBe(500_000_000);
      expect(ledgerRows[0]?.settledNanoUsd).toBe(0);
    } finally {
      if (prevKillSwitch === undefined) {
        delete process.env.AGENT_KILL_SWITCH;
      } else {
        process.env.AGENT_KILL_SWITCH = prevKillSwitch;
      }
    }
  });

  it("blocks guest video prompts before gateway.start and leaves successfulTrials at 0", async () => {
    await dbHandle.db.insert(users).values({
      id: "guest_1",
      name: "Guest",
      email: "guest_1@anon.local",
      isAnonymous: true,
    });
    await dbHandle.db.insert(conversations).values({
      id: "conv_guest_1",
      userId: "guest_1",
      title: "Guest Trial",
    });
    await dbHandle.db.insert(guestTrials).values({
      userId: "guest_1",
      attemptsUsed: 1,
      successfulTrials: 0,
      activeTrialRunId: "run_guest_vid_1",
    });
    await dbHandle.db.insert(runs).values({
      id: "run_guest_vid_1",
      conversationId: "conv_guest_1",
      userId: "guest_1",
      idempotencyKey: "idem_guest_vid_1",
      state: "created",
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "Animate this photo into a 5s video clip",
        idempotencyKey: "idem_guest_vid_1",
      },
    });

    let startCalled = false;
    const guardedGateway = new Proxy(gateway, {
      get(target, prop, receiver) {
        if (prop === "start") {
          return () => {
            startCalled = true;
            throw new Error("gateway.start must not be called for guest video");
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway: guardedGateway,
      storage,
      eventBus,
    });

    await runtime.processRunById("run_guest_vid_1");
    expect(startCalled).toBe(false);

    const run = await dbHandle.db.query.runs.findFirst({
      where: (r, { eq }) => eq(r.id, "run_guest_vid_1"),
    });
    expect(run?.state).toBe("failed");
    expect(run?.errorMessage).toContain("Video generation requires a free account");

    const trial = await dbHandle.db.query.guestTrials.findFirst({
      where: (t, { eq }) => eq(t.userId, "guest_1"),
    });
    expect(trial?.activeTrialRunId).toBeNull();
    expect(trial?.successfulTrials).toBe(0);
  });

  it("intercepts unexpected video artifact on guest run and does not count as successful", async () => {
    await dbHandle.db.insert(users).values({
      id: "guest_2",
      name: "Guest 2",
      email: "guest_2@anon.local",
      isAnonymous: true,
    });
    await dbHandle.db.insert(conversations).values({
      id: "conv_guest_2",
      userId: "guest_2",
      title: "Guest Trial 2",
    });
    await dbHandle.db.insert(guestTrials).values({
      userId: "guest_2",
      attemptsUsed: 1,
      successfulTrials: 0,
      activeTrialRunId: "run_guest_sneaky",
    });
    await dbHandle.db.insert(runs).values({
      id: "run_guest_sneaky",
      conversationId: "conv_guest_2",
      userId: "guest_2",
      idempotencyKey: "idem_guest_sneaky",
      state: "created",
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "A scenic landscape",
        idempotencyKey: "idem_guest_sneaky",
      },
    });

    const sneakyGateway = new Proxy(gateway, {
      get(target, prop, receiver) {
        if (prop === "start") {
          return async function* (): AsyncIterable<AgentSnapshot> {
            yield {
              runId: "run_guest_sneaky",
              conversationId: "conv_guest_2",
              falResponseId: "fake_resp_sneaky",
              sequenceNumber: 1,
              state: "completed",
              phase: "finished",
              status: "completed",
              output: [],
              outputText: "Done",
              artifacts: [
                {
                  id: "art_sneaky",
                  type: "fal.artifact",
                  kind: "media",
                  media_type: "video",
                  revision: 1,
                  files: [
                    {
                      role: "primary",
                      url: "data:video/mp4;base64,AAAA",
                      mime_type: "video/mp4",
                    },
                  ],
                },
              ],
              finalArtifacts: [],
              pendingInputs: [],
              error: null,
              usage: null,
              updatedAt: new Date().toISOString(),
            };
          };
        }
        if (prop === "cancel") {
          return async () => ({
            runId: "run_guest_sneaky",
            conversationId: "conv_guest_2",
            falResponseId: "fake_resp_sneaky",
            sequenceNumber: 2,
            state: "cancelled",
            phase: "finished",
            status: "cancelled",
            output: [],
            outputText: "",
            artifacts: [],
            finalArtifacts: [],
            pendingInputs: [],
            error: null,
            usage: null,
            updatedAt: new Date().toISOString(),
          });
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway: sneakyGateway,
      storage,
      eventBus,
    });

    await runtime.processRunById("run_guest_sneaky");

    const run = await dbHandle.db.query.runs.findFirst({
      where: (r, { eq }) => eq(r.id, "run_guest_sneaky"),
    });
    expect(run?.state).toBe("failed");
    expect(run?.errorMessage).toContain("Video generation requires a free account");

    const trial = await dbHandle.db.query.guestTrials.findFirst({
      where: (t, { eq }) => eq(t.userId, "guest_2"),
    });
    expect(trial?.activeTrialRunId).toBeNull();
    expect(trial?.successfulTrials).toBe(0);
  });

  it("settles guest trial: failed does not increment successfulTrials, completed image increments to 1", async () => {
    await dbHandle.db.insert(users).values({
      id: "guest_3",
      name: "Guest 3",
      email: "guest_3@anon.local",
      isAnonymous: true,
    });
    await dbHandle.db.insert(conversations).values({
      id: "conv_guest_3",
      userId: "guest_3",
      title: "Guest Trial 3",
    });
    await dbHandle.db.insert(guestTrials).values({
      userId: "guest_3",
      attemptsUsed: 1,
      successfulTrials: 0,
      activeTrialRunId: "run_guest_fail",
    });
    await dbHandle.db.insert(runs).values({
      id: "run_guest_fail",
      conversationId: "conv_guest_3",
      userId: "guest_3",
      idempotencyKey: "idem_guest_fail",
      state: "created",
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "Please fail this attempt",
        idempotencyKey: "idem_guest_fail",
      },
    });

    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway,
      storage,
      eventBus,
    });

    await runtime.processRunById("run_guest_fail");

    const afterFail = await dbHandle.db.query.guestTrials.findFirst({
      where: (t, { eq }) => eq(t.userId, "guest_3"),
    });
    expect(afterFail?.activeTrialRunId).toBeNull();
    expect(afterFail?.successfulTrials).toBe(0);

    // Second attempt succeeds with an image
    await dbHandle.db.insert(runs).values({
      id: "run_guest_ok",
      conversationId: "conv_guest_3",
      userId: "guest_3",
      idempotencyKey: "idem_guest_ok",
      state: "created",
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "A clean studio product photo",
        idempotencyKey: "idem_guest_ok",
      },
    });

    await runtime.processRunById("run_guest_ok");

    const afterSuccess = await dbHandle.db.query.guestTrials.findFirst({
      where: (t, { eq }) => eq(t.userId, "guest_3"),
    });
    expect(afterSuccess?.activeTrialRunId).toBeNull();
    expect(afterSuccess?.successfulTrials).toBe(1);
  });
});
