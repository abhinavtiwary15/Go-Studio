import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbHandle, ensureSchema, users, conversations } from "@repo/db";
import {
  checkDbRateLimit,
  createRunWithBudgetReservation,
  getUserUsageSummary,
  recordRateLimitAudit,
} from "../budget";

describe("budget ledger and concurrency locks", () => {
  let handle: DbHandle;

  beforeAll(async () => {
    handle = createDb("memory://");
    await ensureSchema(handle);

    await handle.db.insert(users).values([
      {
        id: "user-a",
        name: "User A",
        email: "a@example.com",
        budgetLimitNanoUsd: 1_000_000_000, // $1.00
      },
      {
        id: "user-b",
        name: "User B",
        email: "b@example.com",
        budgetLimitNanoUsd: 100_000_000, // $0.10 (below default 0.50 reservation)
      },
    ]);

    await handle.db.insert(conversations).values([
      {
        id: "conv-a1",
        userId: "user-a",
        title: "Test A1",
      },
      {
        id: "conv-a2",
        userId: "user-a",
        title: "Test A2",
      },
      {
        id: "conv-b1",
        userId: "user-b",
        title: "Test B1",
      },
    ]);
  });

  afterAll(async () => {
    await handle.close();
  });

  it("reserves budget atomically, deduplicates idempotencyKey, and enforces 1 active run per conversation", async () => {
    const first = await createRunWithBudgetReservation(handle.db, {
      userId: "user-a",
      conversationId: "conv-a1",
      requestBody: {
        prompt: "Draw a studio sneaker",
        idempotencyKey: "idem-key-0001",
      },
    });
    expect(first.deduplicated).toBe(false);
    expect(first.run.state).toBe("created");
    expect(first.run.reservedNanoUsd).toBe(500_000_000);

    // Same idempotencyKey returns existing run
    const replay = await createRunWithBudgetReservation(handle.db, {
      userId: "user-a",
      conversationId: "conv-a1",
      requestBody: {
        prompt: "Draw a studio sneaker",
        idempotencyKey: "idem-key-0001",
      },
    });
    expect(replay.deduplicated).toBe(true);
    expect(replay.run.id).toBe(first.run.id);

    // Different idempotencyKey on same active conversation is rejected
    await expect(
      createRunWithBudgetReservation(handle.db, {
        userId: "user-a",
        conversationId: "conv-a1",
        requestBody: {
          prompt: "Second prompt",
          idempotencyKey: "idem-key-0002",
        },
      }),
    ).rejects.toThrow("Another run is already active");

    const usage = await getUserUsageSummary(handle.db, "user-a");
    expect(usage.reservedNanoUsd).toBe(500_000_000);
    expect(usage.remainingNanoUsd).toBe(500_000_000);
  });

  it("blocks cross-user conversation access and over-budget runs", async () => {
    // User B cannot create run in User A's conversation
    await expect(
      createRunWithBudgetReservation(handle.db, {
        userId: "user-b",
        conversationId: "conv-a2",
        requestBody: {
          prompt: "Sneaky prompt",
          idempotencyKey: "idem-key-0003",
        },
      }),
    ).rejects.toThrow("Conversation not found");

    // User B has insufficient budget
    await expect(
      createRunWithBudgetReservation(handle.db, {
        userId: "user-b",
        conversationId: "conv-b1",
        requestBody: {
          prompt: "Expensive prompt",
          idempotencyKey: "idem-key-0004",
        },
      }),
    ).rejects.toThrow("Insufficient budget");
  });

  it("enforces DB-backed sliding-window rate limits", async () => {
    await recordRateLimitAudit(handle.db, {
      userId: "user-b",
      action: "upload.created",
      resourceType: "upload",
      resourceId: "up-1",
    });

    await expect(
      checkDbRateLimit(handle.db, {
        userId: "user-b",
        action: "upload.created",
        maxPerMinute: 1,
      }),
    ).rejects.toThrow("Too many requests");
  });
});
