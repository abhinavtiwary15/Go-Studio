import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  conversations,
  createDb,
  type DbHandle,
  ensureSchema,
  guestRateEvents,
  guestTrials,
  sql,
  users,
} from "@repo/db";
import {
  cleanupExpiredGuests,
  getGuestTrialStatus,
  hashIp,
  isExplicitVideoRequest,
  reserveGuestTrialAtomic,
} from "../guest";
import { createRunWithBudgetReservation } from "../budget";

describe("guest trial atomic controls, caps, and cleanup", () => {
  let handle: DbHandle;

  beforeAll(async () => {
    handle = createDb("memory://");
    await ensureSchema(handle);
  });

  afterAll(async () => {
    await handle.close();
  });

  it("enforces atomic parallel guest trial reservation (only 1 concurrent attempt succeeds)", async () => {
    await handle.db.insert(users).values({
      id: "guest-parallel",
      name: "Guest Parallel",
      email: "guest-parallel@anon.local",
      isAnonymous: true,
    });

    const ipHash = hashIp("203.0.113.10");
    const results = await Promise.allSettled([
      reserveGuestTrialAtomic(handle.db, {
        userId: "guest-parallel",
        ipHash,
        runId: "run-p1",
      }),
      reserveGuestTrialAtomic(handle.db, {
        userId: "guest-parallel",
        ipHash,
        runId: "run-p2",
      }),
      reserveGuestTrialAtomic(handle.db, {
        userId: "guest-parallel",
        ipHash,
        runId: "run-p3",
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(2);

    const status = await getGuestTrialStatus(handle.db, "guest-parallel");
    expect(status.attemptsUsed).toBe(1);
    expect(status.canRun).toBe(false);
  });

  it("enforces IP hourly rate limit across different anonymous users (cleared cookies)", async () => {
    const prevLimit = process.env.GUEST_IP_RATE_LIMIT_PER_HOUR;
    process.env.GUEST_IP_RATE_LIMIT_PER_HOUR = "2";
    try {
      const ipHash = hashIp("203.0.113.20");
      for (const id of ["guest-ip-1", "guest-ip-2", "guest-ip-3"]) {
        await handle.db.insert(users).values({
          id,
          name: id,
          email: `${id}@anon.local`,
          isAnonymous: true,
        });
      }

      await reserveGuestTrialAtomic(handle.db, {
        userId: "guest-ip-1",
        ipHash,
        runId: "run-ip-1",
      });
      await reserveGuestTrialAtomic(handle.db, {
        userId: "guest-ip-2",
        ipHash,
        runId: "run-ip-2",
      });

      await expect(
        reserveGuestTrialAtomic(handle.db, {
          userId: "guest-ip-3",
          ipHash,
          runId: "run-ip-3",
        }),
      ).rejects.toThrow("Too many guest trials from this network");
    } finally {
      if (prevLimit === undefined) delete process.env.GUEST_IP_RATE_LIMIT_PER_HOUR;
      else process.env.GUEST_IP_RATE_LIMIT_PER_HOUR = prevLimit;
    }
  });

  it("enforces daily guest cap", async () => {
    const prevCap = process.env.GUEST_DAILY_CAP;
    process.env.GUEST_DAILY_CAP = "1";
    try {
      await handle.db.insert(users).values({
        id: "guest-daily-cap",
        name: "Guest Daily",
        email: "guest-daily@anon.local",
        isAnonymous: true,
      });

      await expect(
        reserveGuestTrialAtomic(handle.db, {
          userId: "guest-daily-cap",
          ipHash: hashIp("203.0.113.30"),
          runId: "run-daily-1",
        }),
      ).rejects.toThrow("Daily guest trial capacity has been reached");
    } finally {
      if (prevCap === undefined) delete process.env.GUEST_DAILY_CAP;
      else process.env.GUEST_DAILY_CAP = prevCap;
    }
  });

  it("detects explicit video prompts and direction controls", () => {
    expect(isExplicitVideoRequest("Animate this sneaker")).toBe(true);
    expect(isExplicitVideoRequest("Generate an mp4 clip")).toBe(true);
    expect(isExplicitVideoRequest("Studio sneaker photo")).toBe(false);
    expect(
      isExplicitVideoRequest("Studio sneaker photo", { duration: 5 }),
    ).toBe(true);
    expect(
      isExplicitVideoRequest("Studio sneaker photo", { generateAudio: true }),
    ).toBe(true);
  });

  it("marks guest runs with isGuest=true and allowVideo=false in requestBody", async () => {
    await handle.db.insert(users).values({
      id: "guest-run-policy",
      name: "Guest Policy",
      email: "guest-policy@anon.local",
      isAnonymous: true,
    });
    await handle.db.insert(conversations).values({
      id: "conv-guest-policy",
      userId: "guest-run-policy",
      title: "Guest Conv",
    });

    const { run } = await createRunWithBudgetReservation(handle.db, {
      userId: "guest-run-policy",
      conversationId: "conv-guest-policy",
      requestBody: {
        prompt: "Minimalist ceramic vase on oak table",
        idempotencyKey: "guest-idem-0001",
      },
      isGuest: true,
      ipHash: hashIp("203.0.113.40"),
    });

    expect((run.requestBody as { isGuest?: boolean }).isGuest).toBe(true);
    expect((run.requestBody as { allowVideo?: boolean }).allowVideo).toBe(false);
  });

  it("cleans up unclaimed anonymous users older than 24h while preserving guest_rate_events", async () => {
    const oldDate = new Date(Date.now() - 25 * 60 * 60 * 1000);
    await handle.db.insert(users).values([
      {
        id: "guest-old",
        name: "Old Guest",
        email: "guest-old@anon.local",
        isAnonymous: true,
        createdAt: oldDate,
      },
      {
        id: "user-old-regular",
        name: "Regular User",
        email: "regular-old@example.com",
        isAnonymous: false,
        createdAt: oldDate,
      },
    ]);
    await handle.db.insert(guestTrials).values({
      userId: "guest-old",
      attemptsUsed: 1,
      successfulTrials: 0,
      createdAt: oldDate,
    });

    const [eventsBefore] = await handle.db
      .select({ count: sql<number>`COUNT(*)` })
      .from(guestRateEvents);

    const deletedCount = await cleanupExpiredGuests(handle.db);
    expect(deletedCount).toBeGreaterThanOrEqual(1);

    const [oldGuest] = await handle.db
      .select()
      .from(users)
      .where(sql`${users.id} = 'guest-old'`);
    expect(oldGuest).toBeUndefined();

    const [regularUser] = await handle.db
      .select()
      .from(users)
      .where(sql`${users.id} = 'user-old-regular'`);
    expect(regularUser).toBeDefined();

    const [eventsAfter] = await handle.db
      .select({ count: sql<number>`COUNT(*)` })
      .from(guestRateEvents);
    expect(Number(eventsAfter?.count)).toBe(Number(eventsBefore?.count));
  });
});
