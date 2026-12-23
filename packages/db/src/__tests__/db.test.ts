import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DomainError } from "@repo/domain";
import {
  assertOwnedConversation,
  assertOwnedEntity,
  assertOwnedRun,
  conversations,
  createDb,
  createRunEventBus,
  ensureSchema,
  runs,
  usageLedger,
  users,
  worldEntities,
  type DbHandle,
} from "../index.js";

describe("packages/db (pglite memory://)", () => {
  let handle: DbHandle;

  beforeEach(async () => {
    handle = createDb("memory://");
    await ensureSchema(handle);
    // Verify idempotency
    await ensureSchema(handle);
  });

  afterEach(async () => {
    await handle.close();
  });

  it("enforces at most one active run per conversation and allows subsequent runs after terminal state", async () => {
    const { db } = handle;
    await db.insert(users).values({
      id: "user_1",
      name: "Alice",
      email: "alice@example.com",
    });

    await db.insert(conversations).values({
      id: "conv_1",
      userId: "user_1",
      title: "Test conv",
    });

    await db.insert(runs).values({
      id: "run_1",
      conversationId: "conv_1",
      userId: "user_1",
      idempotencyKey: "idem-key-11111111",
      requestBody: {
        prompt: "A cat",
        idempotencyKey: "idem-key-11111111",
      },
      state: "running",
      reservedNanoUsd: 500_000_000,
    });

    // Second active run in same conversation must fail unique partial index
    await expect(
      db.insert(runs).values({
        id: "run_2",
        conversationId: "conv_1",
        userId: "user_1",
        idempotencyKey: "idem-key-22222222",
        requestBody: {
          prompt: "A dog",
          idempotencyKey: "idem-key-22222222",
        },
        state: "created",
      }),
    ).rejects.toThrow();

    // Mark run_1 completed, then run_2 can be created
    const { eq } = await import("drizzle-orm");
    await db
      .update(runs)
      .set({ state: "completed", settledNanoUsd: 120_000_000 })
      .where(eq(runs.id, "run_1"));

    await db.insert(runs).values({
      id: "run_2",
      conversationId: "conv_1",
      userId: "user_1",
      idempotencyKey: "idem-key-22222222",
      requestBody: {
        prompt: "A dog",
        idempotencyKey: "idem-key-22222222",
      },
      state: "created",
    });

    const ownedRun = await assertOwnedRun(db, "run_2", "user_1");
    expect(ownedRun.id).toBe("run_2");
  });

  it("enforces ownership helpers across users", async () => {
    const { db } = handle;
    await db.insert(users).values([
      { id: "user_1", name: "Alice", email: "alice@example.com" },
      { id: "user_2", name: "Bob", email: "bob@example.com" },
    ]);
    await db.insert(conversations).values({
      id: "conv_1",
      userId: "user_1",
      title: "Private",
    });
    await db.insert(worldEntities).values({
      id: "ent_1",
      userId: "user_1",
      type: "character",
      name: "Mina",
      handle: "mina",
    });

    const conv = await assertOwnedConversation(db, "conv_1", "user_1");
    expect(conv.id).toBe("conv_1");

    await expect(
      assertOwnedConversation(db, "conv_1", "user_2"),
    ).rejects.toBeInstanceOf(DomainError);

    const entity = await assertOwnedEntity(db, "ent_1", "user_1");
    expect(entity.handle).toBe("mina");

    await expect(
      assertOwnedEntity(db, "ent_1", "user_2"),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it("records usage_ledger reserve, settle, and release in nanoUSD", async () => {
    const { db } = handle;
    await db.insert(users).values({
      id: "user_1",
      name: "Alice",
      email: "alice@example.com",
    });

    await db.insert(usageLedger).values([
      {
        id: "led_1",
        userId: "user_1",
        entryType: "reserve",
        reservedNanoUsd: 500_000_000,
      },
      {
        id: "led_2",
        userId: "user_1",
        entryType: "settle",
        settledNanoUsd: 150_000_000,
        releasedNanoUsd: 350_000_000,
        unpricedRequestCount: 0,
      },
    ]);

    const rows = await db.select().from(usageLedger);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.reservedNanoUsd).toBe(500_000_000);
    expect(rows[1]?.settledNanoUsd).toBe(150_000_000);
    expect(rows[1]?.releasedNanoUsd).toBe(350_000_000);
  });

  it("publishes and receives events via InMemoryRunEventBus", async () => {
    const bus = createRunEventBus(handle);
    const received: unknown[] = [];
    const unsubscribe = await bus.subscribe("run_1", (payload) => {
      received.push(payload);
    });

    await bus.publish("run_1", { state: "running", sequenceNumber: 1 });
    expect(received).toEqual([{ state: "running", sequenceNumber: 1 }]);

    await unsubscribe();
    await bus.publish("run_1", { state: "completed", sequenceNumber: 2 });
    expect(received).toHaveLength(1);
    await bus.close();
  });
});
