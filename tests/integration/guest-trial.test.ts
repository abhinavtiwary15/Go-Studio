import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeAgentGateway } from "@repo/agent";
import {
  artifacts,
  assertOwnedArtifact,
  assertOwnedConversation,
  assertOwnedRun,
  conversations,
  createDb,
  ensureSchema,
  eq,
  InMemoryRunEventBus,
  runs,
  users,
  type DbHandle,
} from "@repo/db";
import { DomainError } from "@repo/domain";
import { createWorkerRuntime, InMemoryArtifactStorage } from "@repo/worker";
import {
  getGuestTrialStatus,
  hashIp,
  isExplicitVideoRequest,
  reserveGuestTrialAtomic,
} from "../../apps/web/src/lib/server/guest.ts";

describe("Phase 3 Guest Trial Integration Suite", () => {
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
        id: "guest_a",
        name: "Guest A",
        email: "guest-a@anon.local",
        isAnonymous: true,
      },
      {
        id: "guest_b",
        name: "Guest B",
        email: "guest-b@anon.local",
        isAnonymous: true,
      },
    ]);

    await dbHandle.db.insert(conversations).values([
      {
        id: "conv_guest_a",
        userId: "guest_a",
        title: "Guest A Session",
      },
      {
        id: "conv_guest_b",
        userId: "guest_b",
        title: "Guest B Session",
      },
    ]);
  });

  afterEach(async () => {
    await eventBus.close();
    await dbHandle.close();
  });

  it("allows 1 successful image trial and blocks subsequent runs with GUEST_TRIAL_EXHAUSTED", async () => {
    const ipHash = hashIp("10.0.0.10");
    const runId1 = "run_guest_ok_1";

    await dbHandle.db.insert(runs).values({
      id: runId1,
      conversationId: "conv_guest_a",
      userId: "guest_a",
      idempotencyKey: "idem_guest_ok_1",
      state: "created",
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "Minimalist ceramic vase on stone",
        idempotencyKey: "idem_guest_ok_1",
        allowVideo: false,
        isGuest: true,
      },
    });

    await reserveGuestTrialAtomic(dbHandle.db, {
      userId: "guest_a",
      ipHash,
      runId: runId1,
    });

    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway,
      storage,
      eventBus,
    });
    await runtime.processRunById(runId1);

    const status = await getGuestTrialStatus(dbHandle.db, "guest_a");
    expect(status.attemptsUsed).toBe(1);
    expect(status.successfulTrials).toBe(1);
    expect(status.canRun).toBe(false);

    await expect(
      reserveGuestTrialAtomic(dbHandle.db, {
        userId: "guest_a",
        ipHash,
        runId: "run_guest_ok_2",
      }),
    ).rejects.toMatchObject({
      code: "GUEST_TRIAL_EXHAUSTED",
      statusCode: 403,
    });
  });

  it("atomic parallel reservation allows only 1 of 2 simultaneous guest run requests", async () => {
    const ipHash = hashIp("10.0.0.11");
    const results = await Promise.allSettled([
      reserveGuestTrialAtomic(dbHandle.db, {
        userId: "guest_a",
        ipHash,
        runId: "run_par_1",
      }),
      reserveGuestTrialAtomic(dbHandle.db, {
        userId: "guest_a",
        ipHash,
        runId: "run_par_2",
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(DomainError);
  });

  it("failed runs do not consume successfulTrials, but 3 total attempts cap further runs", async () => {
    const ipHash = hashIp("10.0.0.12");
    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway,
      storage,
      eventBus,
    });

    for (let i = 1; i <= 3; i += 1) {
      const runId = `run_fail_${i}`;
      await dbHandle.db.insert(runs).values({
        id: runId,
        conversationId: "conv_guest_a",
        userId: "guest_a",
        idempotencyKey: `idem_fail_${i}`,
        state: "created",
        reservedNanoUsd: 500_000_000,
        requestBody: {
          prompt: "Please fail this run",
          idempotencyKey: `idem_fail_${i}`,
          allowVideo: false,
          isGuest: true,
        },
      });

      await reserveGuestTrialAtomic(dbHandle.db, {
        userId: "guest_a",
        ipHash,
        runId,
      });

      await runtime.processRunById(runId);
    }

    const status = await getGuestTrialStatus(dbHandle.db, "guest_a");
    expect(status.successfulTrials).toBe(0);
    expect(status.attemptsUsed).toBe(3);
    expect(status.canRun).toBe(false);

    await expect(
      reserveGuestTrialAtomic(dbHandle.db, {
        userId: "guest_a",
        ipHash,
        runId: "run_fail_4",
      }),
    ).rejects.toMatchObject({
      code: "GUEST_TRIAL_EXHAUSTED",
      statusCode: 403,
    });
  });

  it("blocks video for guests at both request detection and worker/FakeAgentGateway", async () => {
    expect(isExplicitVideoRequest("Animate a poster")).toBe(true);
    expect(isExplicitVideoRequest("Create a product video")).toBe(true);
    expect(isExplicitVideoRequest("Minimalist vase")).toBe(false);

    const ipHash = hashIp("10.0.0.13");
    const runId = "run_guest_vid";
    await dbHandle.db.insert(runs).values({
      id: runId,
      conversationId: "conv_guest_a",
      userId: "guest_a",
      idempotencyKey: "idem_guest_vid",
      state: "created",
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "Animate this scene as a video clip",
        idempotencyKey: "idem_guest_vid",
        allowVideo: false,
        isGuest: true,
      },
    });

    await reserveGuestTrialAtomic(dbHandle.db, {
      userId: "guest_a",
      ipHash,
      runId,
    });

    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway,
      storage,
      eventBus,
    });
    await runtime.processRunById(runId);

    const runRow = await dbHandle.db.query.runs.findFirst({
      where: (r, { eq: eqOp }) => eqOp(r.id, runId),
    });
    expect(runRow?.state).toBe("failed");
    expect(runRow?.errorMessage).toContain("Video generation requires a free account");

    const status = await getGuestTrialStatus(dbHandle.db, "guest_a");
    expect(status.successfulTrials).toBe(0);
  });

  it("enforces per-IP hourly cap and global daily cap even across cleared cookies (new anonymous users)", async () => {
    const prevIpCap = process.env.GUEST_IP_RATE_LIMIT_PER_HOUR;
    const prevDailyCap = process.env.GUEST_DAILY_CAP;
    process.env.GUEST_IP_RATE_LIMIT_PER_HOUR = "2";
    process.env.GUEST_DAILY_CAP = "10";

    try {
      const sharedIp = hashIp("203.0.113.5");
      await dbHandle.db.insert(users).values({
        id: "guest_c",
        name: "Guest C",
        email: "guest-c@anon.local",
        isAnonymous: true,
      });

      await reserveGuestTrialAtomic(dbHandle.db, {
        userId: "guest_a",
        ipHash: sharedIp,
        runId: "r_ip_1",
      });
      await reserveGuestTrialAtomic(dbHandle.db, {
        userId: "guest_b",
        ipHash: sharedIp,
        runId: "r_ip_2",
      });

      // 3rd anonymous user from the same IP is blocked even with fresh cookies
      await expect(
        reserveGuestTrialAtomic(dbHandle.db, {
          userId: "guest_c",
          ipHash: sharedIp,
          runId: "r_ip_3",
        }),
      ).rejects.toMatchObject({
        code: "RATE_LIMITED",
        statusCode: 429,
      });

      // Daily cap check with a different IP
      process.env.GUEST_DAILY_CAP = "2";
      await expect(
        reserveGuestTrialAtomic(dbHandle.db, {
          userId: "guest_c",
          ipHash: hashIp("203.0.113.99"),
          runId: "r_daily_3",
        }),
      ).rejects.toMatchObject({
        code: "GUEST_DAILY_CAP_REACHED",
        statusCode: 429,
      });
    } finally {
      if (prevIpCap === undefined) delete process.env.GUEST_IP_RATE_LIMIT_PER_HOUR;
      else process.env.GUEST_IP_RATE_LIMIT_PER_HOUR = prevIpCap;
      if (prevDailyCap === undefined) delete process.env.GUEST_DAILY_CAP;
      else process.env.GUEST_DAILY_CAP = prevDailyCap;
    }
  });

  it("enforces cross-guest ownership isolation on conversations, runs, and artifacts", async () => {
    const runId = "run_guest_iso";
    await dbHandle.db.insert(runs).values({
      id: runId,
      conversationId: "conv_guest_a",
      userId: "guest_a",
      idempotencyKey: "idem_guest_iso",
      state: "created",
      reservedNanoUsd: 500_000_000,
      requestBody: {
        prompt: "Minimalist studio vase",
        idempotencyKey: "idem_guest_iso",
        allowVideo: false,
        isGuest: true,
      },
    });

    const runtime = createWorkerRuntime({
      db: dbHandle.db,
      gateway,
      storage,
      eventBus,
    });
    await runtime.processRunById(runId);

    const [artifact] = await dbHandle.db
      .select()
      .from(artifacts)
      .where(eq(artifacts.runId, runId))
      .limit(1);
    expect(artifact).toBeDefined();

    await expect(
      assertOwnedConversation(dbHandle.db, "conv_guest_a", "guest_b"),
    ).rejects.toMatchObject({ code: "NOT_FOUND", statusCode: 404 });
    await expect(
      assertOwnedRun(dbHandle.db, runId, "guest_b"),
    ).rejects.toMatchObject({ code: "NOT_FOUND", statusCode: 404 });
    await expect(
      assertOwnedArtifact(dbHandle.db, artifact!.id, "guest_b"),
    ).rejects.toMatchObject({ code: "NOT_FOUND", statusCode: 404 });
  });
});
