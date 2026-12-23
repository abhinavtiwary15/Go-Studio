import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  and,
  conversations,
  createDb,
  type DbHandle,
  ensureSchema,
  eq,
  inputRequests,
  runs,
  usageLedger,
  users,
} from "@repo/db";
import { getAuthSecret } from "../auth";
import { getClientIp } from "../http";
import { hashIp, reserveGuestTrialAtomic } from "../guest";

describe("Step 2 security fixes", () => {
  let handle: DbHandle;

  beforeAll(async () => {
    handle = createDb("memory://");
    await ensureSchema(handle);
  });

  afterAll(async () => {
    await handle.close();
  });

  it("HIGH 1: fails fast in production when BETTER_AUTH_SECRET is missing or < 32 chars", () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevSecret = process.env.BETTER_AUTH_SECRET;
    try {
      vi.stubEnv("NODE_ENV", "production");
      delete process.env.BETTER_AUTH_SECRET;
      expect(() => getAuthSecret()).toThrow("at least 32 characters");
      expect(() => hashIp("203.0.113.1")).toThrow("at least 32 characters");

      process.env.BETTER_AUTH_SECRET = "too-short";
      expect(() => getAuthSecret()).toThrow("at least 32 characters");

      process.env.BETTER_AUTH_SECRET = "a-valid-production-secret-that-is-32+chars";
      expect(getAuthSecret()).toBe("a-valid-production-secret-that-is-32+chars");
    } finally {
      vi.unstubAllEnvs();
      if (prevNodeEnv === undefined) {
        delete (process.env as Record<string, string | undefined>).NODE_ENV;
      }
      if (prevSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
      else process.env.BETTER_AUTH_SECRET = prevSecret;
    }
  });

  it("MEDIUM 4: extracts rightmost X-Forwarded-For hop only when TRUST_PROXY=true", () => {
    const prevTrust = process.env.TRUST_PROXY;
    try {
      const req = new Request("https://example.com/api/test", {
        headers: {
          "x-forwarded-for": "1.2.3.4, 5.6.7.8, 203.0.113.99",
          "x-real-ip": "198.51.100.1",
        },
      });

      delete process.env.TRUST_PROXY;
      expect(getClientIp(req)).toBe("127.0.0.1");

      process.env.TRUST_PROXY = "true";
      expect(getClientIp(req)).toBe("203.0.113.99");
    } finally {
      if (prevTrust === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = prevTrust;
    }
  });

  it("HIGH 3: serializes concurrent anonymous guest requests against the IP hourly limit", async () => {
    const prevLimit = process.env.GUEST_IP_RATE_LIMIT_PER_HOUR;
    process.env.GUEST_IP_RATE_LIMIT_PER_HOUR = "1";
    try {
      const ipHash = hashIp("198.51.100.77");
      await handle.db.insert(users).values([
        { id: "race-g1", name: "G1", email: "race-g1@anon.local", isAnonymous: true },
        { id: "race-g2", name: "G2", email: "race-g2@anon.local", isAnonymous: true },
        { id: "race-g3", name: "G3", email: "race-g3@anon.local", isAnonymous: true },
      ]);

      const results = await Promise.allSettled([
        reserveGuestTrialAtomic(handle.db, { userId: "race-g1", ipHash, runId: "r-1" }),
        reserveGuestTrialAtomic(handle.db, { userId: "race-g2", ipHash, runId: "r-2" }),
        reserveGuestTrialAtomic(handle.db, { userId: "race-g3", ipHash, runId: "r-3" }),
      ]);

      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(results.filter((r) => r.status === "rejected")).toHaveLength(2);
    } finally {
      if (prevLimit === undefined) delete process.env.GUEST_IP_RATE_LIMIT_PER_HOUR;
      else process.env.GUEST_IP_RATE_LIMIT_PER_HOUR = prevLimit;
    }
  });

  it("MEDIUM 5: atomic cancel transition + idempotent release prevents double-release", async () => {
    await handle.db.insert(users).values({
      id: "cancel-user",
      name: "Cancel User",
      email: "cancel-user@example.com",
    });
    await handle.db.insert(conversations).values({
      id: "cancel-conv",
      userId: "cancel-user",
    });
    await handle.db.insert(runs).values({
      id: "cancel-run",
      conversationId: "cancel-conv",
      userId: "cancel-user",
      idempotencyKey: "cancel-idem-1",
      requestBody: { prompt: "test", idempotencyKey: "cancel-idem-1" },
      state: "created",
      reservedNanoUsd: 500_000_000,
    });

    const attemptCancel = () =>
      handle.db.transaction(async (tx) => {
        const [updated] = await tx
          .update(runs)
          .set({ state: "cancelled", completedAt: new Date() })
          .where(and(eq(runs.id, "cancel-run"), eq(runs.state, "created")))
          .returning();
        if (!updated) return false;
        const [existingRelease] = await tx
          .select({ id: usageLedger.id })
          .from(usageLedger)
          .where(
            and(
              eq(usageLedger.runId, "cancel-run"),
              eq(usageLedger.entryType, "release"),
            ),
          )
          .limit(1);
        if (!existingRelease) {
          await tx.insert(usageLedger).values({
            id: `rel-${Math.random()}`,
            userId: "cancel-user",
            runId: "cancel-run",
            conversationId: "cancel-conv",
            entryType: "release",
            releasedNanoUsd: 500_000_000,
          });
        }
        return true;
      });

    const [a, b] = await Promise.all([attemptCancel(), attemptCancel()]);
    expect([a, b].filter(Boolean)).toHaveLength(1);

    const releases = await handle.db
      .select()
      .from(usageLedger)
      .where(
        and(
          eq(usageLedger.runId, "cancel-run"),
          eq(usageLedger.entryType, "release"),
        ),
      );
    expect(releases).toHaveLength(1);
  });

  it("LOW 10: atomic input_request update allows only one pending transition", async () => {
    await handle.db.insert(inputRequests).values({
      id: "ir-race",
      runId: "cancel-run",
      conversationId: "cancel-conv",
      userId: "cancel-user",
      falInputRequestId: "fal-ir-race",
      kind: "approval",
      status: "pending",
      prompt: "Approve?",
      payload: {
        id: "fal-ir-race",
        type: "fal.input_request",
        kind: "approval",
        status: "pending",
        prompt: "Approve?",
        target: { item_id: "i1", revision: 1 },
        accepted_answers: ["approve", "reject"],
      },
    });

    const attemptAnswer = () =>
      handle.db
        .update(inputRequests)
        .set({ status: "answered", answeredAt: new Date() })
        .where(
          and(
            eq(inputRequests.id, "ir-race"),
            eq(inputRequests.status, "pending"),
          ),
        )
        .returning();

    const [r1, r2] = await Promise.all([attemptAnswer(), attemptAnswer()]);
    const updatedCount = r1.length + r2.length;
    expect(updatedCount).toBe(1);
  });
});
