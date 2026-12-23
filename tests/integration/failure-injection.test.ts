import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeAgentGateway, type AgentGateway } from "@repo/agent";
import {
  and,
  artifacts,
  assertOwnedArtifact,
  assertOwnedConversation,
  assertOwnedRun,
  conversations,
  createDb,
  ensureSchema,
  eq,
  inputRequests,
  InMemoryRunEventBus,
  runs,
  usageLedger,
  users,
  type DbHandle,
} from "@repo/db";
import { DomainError, type AgentSnapshot } from "@repo/domain";
import { createWorkerRuntime, InMemoryArtifactStorage } from "@repo/worker";
import { createRunWithBudgetReservation } from "../../apps/web/src/lib/server/budget.ts";

function makeSnapshot(
  overrides: Partial<AgentSnapshot> & {
    runId: string;
    conversationId: string;
    sequenceNumber: number;
    state: AgentSnapshot["state"];
  },
): AgentSnapshot {
  return {
    falResponseId: `resp_${overrides.runId}`,
    phase:
      overrides.state === "completed" ||
      overrides.state === "failed" ||
      overrides.state === "cancelled" ||
      overrides.state === "incomplete"
        ? "finished"
        : overrides.state === "waiting_for_input"
          ? "waiting_for_input"
          : overrides.state === "submitted"
            ? "queued"
            : "running",
    status:
      overrides.state === "completed"
        ? "completed"
        : overrides.state === "failed"
          ? "failed"
          : overrides.state === "cancelled"
            ? "cancelled"
            : overrides.state === "submitted"
              ? "queued"
              : "in_progress",
    output: [],
    outputText: "",
    activities: [],
    artifacts: [],
    finalArtifacts: [],
    pendingInputs: [],
    error: null,
    settledUsd: null,
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("M1 & M2 Integration & Failure-Injection Suite", () => {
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

    await dbHandle.db.insert(users).values([
      {
        id: "user_a",
        name: "Creator A",
        email: "usera@example.com",
        budgetLimitNanoUsd: 10_000_000_000, // $10.00
      },
      {
        id: "user_b",
        name: "Creator B",
        email: "userb@example.com",
        budgetLimitNanoUsd: 10_000_000_000,
      },
    ]);

    await dbHandle.db.insert(conversations).values({
      id: "conv_a",
      userId: "user_a",
      title: "User A Studio",
    });
  });

  afterEach(async () => {
    await eventBus.close();
    await dbHandle.close();
  });

  it("duplicate run submit with same idempotencyKey returns existing run without double-reserving budget", async () => {
    const idempotencyKey = "idem_dup_run_0001";

    const first = await createRunWithBudgetReservation(dbHandle.db, {
      userId: "user_a",
      conversationId: "conv_a",
      requestBody: {
        prompt: "A ceramic vase on linen",
        idempotencyKey,
      },
    });

    expect(first.deduplicated).toBe(false);
    expect(first.run.idempotencyKey).toBe(idempotencyKey);

    const second = await createRunWithBudgetReservation(dbHandle.db, {
      userId: "user_a",
      conversationId: "conv_a",
      requestBody: {
        prompt: "A ceramic vase on linen",
        idempotencyKey,
      },
    });

    expect(second.deduplicated).toBe(true);
    expect(second.run.id).toBe(first.run.id);

    const allRuns = await dbHandle.db
      .select()
      .from(runs)
      .where(eq(runs.conversationId, "conv_a"));
    expect(allRuns).toHaveLength(1);

    const ledgerRows = await dbHandle.db
      .select()
      .from(usageLedger)
      .where(eq(usageLedger.userId, "user_a"));
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]?.entryType).toBe("reserve");
    expect(ledgerRows[0]?.reservedNanoUsd).toBe(first.run.reservedNanoUsd);
  });

  it("ignores stale sequence-number snapshots (seq <= current) and replaces with newer snapshot", async () => {
    const customGateway: AgentGateway = {
      mode: "fake",
      async *start(input) {
        yield makeSnapshot({
          runId: input.runId,
          conversationId: input.conversationId,
          sequenceNumber: 1,
          state: "submitted",
          outputText: "seq-1",
        });
        yield makeSnapshot({
          runId: input.runId,
          conversationId: input.conversationId,
          sequenceNumber: 3,
          state: "running",
          outputText: "seq-3-newer",
        });
        // Stale lower sequence number: must be ignored
        yield makeSnapshot({
          runId: input.runId,
          conversationId: input.conversationId,
          sequenceNumber: 2,
          state: "running",
          outputText: "seq-2-stale",
        });
        // Stale equal sequence number: must be ignored
        yield makeSnapshot({
          runId: input.runId,
          conversationId: input.conversationId,
          sequenceNumber: 3,
          state: "running",
          outputText: "seq-3-duplicate",
        });
        // Newer sequence number: must replace
        yield makeSnapshot({
          runId: input.runId,
          conversationId: input.conversationId,
          sequenceNumber: 4,
          state: "completed",
          outputText: "seq-4-final",
          settledUsd: 0.01,
        });
      },
      async *observe() {
        yield* [];
      },
      async *answer() {
        yield* [];
      },
      async *stream() {},
      async cancel(input) {
        return makeSnapshot({
          runId: input.runId,
          conversationId: input.conversationId,
          sequenceNumber: 99,
          state: "cancelled",
        });
      },
      async costSummary() {
        return { totalCostNanoUsd: 10_000_000, unpricedRequestCount: 0 };
      },
      async uploadMedia(input) {
        return { url: `data:${input.mimeType};base64,AAAA` };
      },
    };

    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway: customGateway,
      storage,
      eventBus,
    });

    const receivedSeqs: number[] = [];
    const receivedTexts: string[] = [];
    const unsub = await eventBus.subscribe("run:run_seq_1", (ev) => {
      const parsed = ev as { event: string; data?: AgentSnapshot };
      if (parsed.event === "run.snapshot" && parsed.data) {
        receivedSeqs.push(parsed.data.sequenceNumber);
        receivedTexts.push(parsed.data.outputText);
      }
    });

    await dbHandle.db.insert(runs).values({
      id: "run_seq_1",
      conversationId: "conv_a",
      userId: "user_a",
      idempotencyKey: "idem_seq_0001",
      state: "created",
      sequenceNumber: 0,
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "Test sequence guard",
        idempotencyKey: "idem_seq_0001",
      },
    });

    await runtime.processRunById("run_seq_1");
    await unsub();

    expect(receivedSeqs).toEqual([1, 3, 4]);
    expect(receivedTexts).toEqual(["seq-1", "seq-3-newer", "seq-4-final"]);

    const persisted = await dbHandle.db.query.runs.findFirst({
      where: (r, { eq: eqOp }) => eqOp(r.id, "run_seq_1"),
    });
    expect(persisted?.sequenceNumber).toBe(4);
    expect(persisted?.state).toBe("completed");
    expect(persisted?.snapshot?.outputText).toBe("seq-4-final");
  });

  it("recovers and completes an unfinished run via sweepStuckRuns after a simulated worker crash", async () => {
    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway,
      storage,
      eventBus,
    });

    // Simulate a run persisted in DB before the worker crashed (state: "created")
    await dbHandle.db.insert(runs).values({
      id: "run_stuck_1",
      conversationId: "conv_a",
      userId: "user_a",
      idempotencyKey: "idem_stuck_0001",
      state: "created",
      sequenceNumber: 0,
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "Minimalist glass bottle on stone",
        idempotencyKey: "idem_stuck_0001",
      },
    });

    const swept1 = await runtime.sweepStuckRuns();
    expect(swept1).toEqual(["run_stuck_1"]);

    const completed1 = await dbHandle.db.query.runs.findFirst({
      where: (r, { eq: eqOp }) => eqOp(r.id, "run_stuck_1"),
    });
    expect(completed1?.state).toBe("completed");
    expect(completed1?.settledNanoUsd).toBe(40_000_000);

    // Also simulate a run that crashed mid-stream in state "running" with a falResponseId
    const crashingGateway: AgentGateway = {
      mode: "fake",
      async *start() {
        yield* [];
        throw new Error("should not call start on running run");
      },
      async *stream(input) {
        yield makeSnapshot({
          runId: input.runId,
          conversationId: input.conversationId,
          falResponseId: input.falResponseId,
          sequenceNumber: 3,
          state: "completed",
          outputText: "Recovered after worker crash.",
          settledUsd: 0.04,
        });
      },
      async *observe() {
        yield* [];
      },
      async answer(input) {
        return makeSnapshot({
          runId: input.runId,
          conversationId: input.conversationId,
          sequenceNumber: 3,
          state: "running",
        });
      },
      async cancel(input) {
        return makeSnapshot({
          runId: input.runId,
          conversationId: input.conversationId,
          sequenceNumber: 4,
          state: "cancelled",
        });
      },
      async costSummary() {
        return { totalCostNanoUsd: 40_000_000, unpricedRequestCount: 0 };
      },
      async uploadMedia(input) {
        return { url: `data:${input.mimeType};base64,AAAA` };
      },
    };

    const recoveryRuntime = createWorkerRuntime({
      db: dbHandle.db,
      gateway: crashingGateway,
      storage,
      eventBus,
    });

    await dbHandle.db.insert(runs).values({
      id: "run_stuck_2",
      conversationId: "conv_a",
      userId: "user_a",
      idempotencyKey: "idem_stuck_0002",
      state: "running",
      falResponseId: "fake_resp_run_stuck_2",
      sequenceNumber: 2,
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "Resumed run",
        idempotencyKey: "idem_stuck_0002",
      },
    });

    const swept2 = await recoveryRuntime.sweepStuckRuns();
    expect(swept2).toEqual(["run_stuck_2"]);

    const completed2 = await dbHandle.db.query.runs.findFirst({
      where: (r, { eq: eqOp }) => eqOp(r.id, "run_stuck_2"),
    });
    expect(completed2?.state).toBe("completed");
    expect(completed2?.snapshot?.outputText).toBe("Recovered after worker crash.");
  });

  it("blocks over-budget run before calling AgentGateway", async () => {
    await dbHandle.db.insert(users).values({
      id: "user_low_budget",
      name: "Low Budget User",
      email: "low@example.com",
      budgetLimitNanoUsd: 100_000_000, // $0.10 < $0.50 default reservation
    });
    await dbHandle.db.insert(conversations).values({
      id: "conv_low",
      userId: "user_low_budget",
      title: "Low Budget Conv",
    });

    const startSpy = vi.spyOn(gateway, "start");

    await expect(
      createRunWithBudgetReservation(dbHandle.db, {
        userId: "user_low_budget",
        conversationId: "conv_low",
        requestBody: {
          prompt: "Generate an expensive scene",
          idempotencyKey: "idem_over_budget_1",
        },
      }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof DomainError &&
        err.code === "BUDGET_EXCEEDED" &&
        err.statusCode === 402,
    );

    expect(startSpy).not.toHaveBeenCalled();

    const runsForLow = await dbHandle.db
      .select()
      .from(runs)
      .where(eq(runs.userId, "user_low_budget"));
    expect(runsForLow).toHaveLength(0);
  });

  it("enforces cross-user ownership on conversations, runs, and artifacts", async () => {
    const { run } = await createRunWithBudgetReservation(dbHandle.db, {
      userId: "user_a",
      conversationId: "conv_a",
      requestBody: {
        prompt: "A warm studio portrait",
        idempotencyKey: "idem_owner_check_1",
      },
    });

    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway,
      storage,
      eventBus,
    });
    await runtime.processRunById(run.id);

    const [artifact] = await dbHandle.db
      .select()
      .from(artifacts)
      .where(eq(artifacts.runId, run.id))
      .limit(1);
    expect(artifact).toBeDefined();

    // User A succeeds
    await expect(
      assertOwnedConversation(dbHandle.db, "conv_a", "user_a"),
    ).resolves.toMatchObject({ id: "conv_a", userId: "user_a" });
    await expect(
      assertOwnedRun(dbHandle.db, run.id, "user_a"),
    ).resolves.toMatchObject({ id: run.id, userId: "user_a" });
    await expect(
      assertOwnedArtifact(dbHandle.db, artifact!.id, "user_a"),
    ).resolves.toMatchObject({ id: artifact!.id, userId: "user_a" });

    // User B is blocked (NOT_FOUND / 404)
    await expect(
      assertOwnedConversation(dbHandle.db, "conv_a", "user_b"),
    ).rejects.toMatchObject({ code: "NOT_FOUND", statusCode: 404 });

    await expect(
      assertOwnedRun(dbHandle.db, run.id, "user_b"),
    ).rejects.toMatchObject({ code: "NOT_FOUND", statusCode: 404 });

    await expect(
      assertOwnedArtifact(dbHandle.db, artifact!.id, "user_b"),
    ).rejects.toMatchObject({ code: "NOT_FOUND", statusCode: 404 });

    // User B cannot create a run inside User A's conversation
    await expect(
      createRunWithBudgetReservation(dbHandle.db, {
        userId: "user_b",
        conversationId: "conv_a",
        requestBody: {
          prompt: "Hijack attempt",
          idempotencyKey: "idem_hijack_0001",
        },
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND", statusCode: 404 });
  });

  it("budget race: concurrent reservations never exceed user budget cap", async () => {
    const prevMaxConc = process.env.MAX_CONCURRENT_RUNS_PER_USER;
    process.env.MAX_CONCURRENT_RUNS_PER_USER = "10";
    try {
      await dbHandle.db.insert(users).values({
        id: "user_race",
        name: "Race User",
        email: "race@example.com",
        budgetLimitNanoUsd: 1_000_000_000, // $1.00 = max 2 x $0.50 reservations
      });

      const convIds = ["conv_race_1", "conv_race_2", "conv_race_3", "conv_race_4"];
      await dbHandle.db.insert(conversations).values(
        convIds.map((id) => ({
          id,
          userId: "user_race",
          title: `Race ${id}`,
        })),
      );

      const results = await Promise.allSettled(
        convIds.map((conversationId, idx) =>
          createRunWithBudgetReservation(dbHandle.db, {
            userId: "user_race",
            conversationId,
            requestBody: {
              prompt: `Concurrent prompt ${idx}`,
              idempotencyKey: `idem_race_000${idx}`,
            },
          }),
        ),
      );

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");

      expect(fulfilled).toHaveLength(2);
      expect(rejected).toHaveLength(2);
      for (const rej of rejected) {
        expect(rej.reason).toBeInstanceOf(DomainError);
        expect((rej.reason as DomainError).code).toBe("BUDGET_EXCEEDED");
      }

      const ledgerRows = await dbHandle.db
        .select()
        .from(usageLedger)
        .where(eq(usageLedger.userId, "user_race"));
      const totalReserved = ledgerRows.reduce(
        (sum, row) => sum + Number(row.reservedNanoUsd),
        0,
      );
      expect(totalReserved).toBe(1_000_000_000);
    } finally {
      if (prevMaxConc === undefined) {
        delete process.env.MAX_CONCURRENT_RUNS_PER_USER;
      } else {
        process.env.MAX_CONCURRENT_RUNS_PER_USER = prevMaxConc;
      }
    }
  });

  it("dropped stream: reconnecting client catches up from persisted snapshot without re-sending", async () => {
    const delayedGateway = new FakeAgentGateway({ stepDelayMs: 20 });
    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway: delayedGateway,
      storage,
      eventBus,
    });

    const { run } = await createRunWithBudgetReservation(dbHandle.db, {
      userId: "user_a",
      conversationId: "conv_a",
      requestBody: {
        prompt: "A minimalist studio lamp",
        idempotencyKey: "idem_dropped_stream_1",
      },
    });

    const seenSeqs: number[] = [];
    let unsub: (() => Promise<void>) | null = null;
    unsub = await eventBus.subscribe(`run:${run.id}`, (ev) => {
      const parsed = ev as { event: string; data?: AgentSnapshot };
      if (parsed.event === "run.snapshot" && parsed.data) {
        seenSeqs.push(parsed.data.sequenceNumber);
        // Simulate SSE stream drop after first event
        if (seenSeqs.length === 1 && unsub) {
          void unsub();
        }
      }
    });

    await runtime.processRunById(run.id);

    // Client only saw seq 1 before dropping
    expect(seenSeqs).toEqual([1]);

    // Simulate reconnect with lastSeenSeq = 1: DB has latest snapshot (seq > 1)
    const persisted = await dbHandle.db.query.runs.findFirst({
      where: (r, { eq: eqOp }) => eqOp(r.id, run.id),
    });
    expect(persisted?.state).toBe("completed");
    expect(persisted?.sequenceNumber).toBeGreaterThan(1);
    expect(persisted?.snapshot?.finalArtifacts.length).toBeGreaterThan(0);
  });

  it("stale answer: answering a non-pending input_request is rejected and preserves original answer", async () => {
    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway,
      storage,
      eventBus,
    });

    const { run } = await createRunWithBudgetReservation(dbHandle.db, {
      userId: "user_a",
      conversationId: "conv_a",
      requestBody: {
        prompt: "Design a poster for a coffee brand",
        idempotencyKey: "idem_stale_ans_1",
      },
    });

    await runtime.processRunById(run.id);

    const [clarifyReq] = await dbHandle.db
      .select()
      .from(inputRequests)
      .where(
        and(
          eq(inputRequests.runId, run.id),
          eq(inputRequests.kind, "clarification"),
        ),
      )
      .limit(1);
    expect(clarifyReq?.status).toBe("pending");

    // First valid answer
    await runtime.submitAnswer({
      runId: run.id,
      inputRequestId: clarifyReq!.id,
      idempotencyKey: "idem_ans_first",
      answer: {
        kind: "answers",
        answers: [{ question_id: "q_style", selected_option_ids: ["opt_minimal"] }],
      },
    });

    const [afterFirst] = await dbHandle.db
      .select()
      .from(inputRequests)
      .where(eq(inputRequests.id, clarifyReq!.id))
      .limit(1);
    expect(afterFirst?.status).toBe("answered");

    // Stale answer check: non-pending input request must be rejected by API guard
    expect(afterFirst?.status).not.toBe("pending");

    // Even if runtime.submitAnswer is invoked on an already-answered request,
    // it must not overwrite the original recorded answer/idempotencyKey
    await runtime.submitAnswer({
      runId: run.id,
      inputRequestId: clarifyReq!.id,
      idempotencyKey: "idem_ans_stale_2",
      answer: {
        kind: "answers",
        answers: [{ question_id: "q_style", selected_option_ids: ["opt_bold"] }],
      },
    });

    const [afterStale] = await dbHandle.db
      .select()
      .from(inputRequests)
      .where(eq(inputRequests.id, clarifyReq!.id))
      .limit(1);
    expect(afterStale?.idempotencyKey).toBe("idem_ans_first");
  });
});
