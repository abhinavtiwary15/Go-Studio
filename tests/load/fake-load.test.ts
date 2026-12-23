import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeAgentGateway } from "@repo/agent";
import {
  conversations,
  createDb,
  ensureSchema,
  eq,
  InMemoryRunEventBus,
  runs,
  usageLedger,
  users,
  type DbHandle,
} from "@repo/db";
import type { RunEvent } from "@repo/domain";
import { createWorkerRuntime, InMemoryArtifactStorage } from "@repo/worker";
import { createRunWithBudgetReservation } from "../../apps/web/src/lib/server/budget.ts";

describe("Load Test (FakeAgentGateway + PGlite)", () => {
  let dbHandle: DbHandle;
  let eventBus: InMemoryRunEventBus;
  let storage: InMemoryArtifactStorage;
  let gateway: FakeAgentGateway;

  beforeEach(async () => {
    dbHandle = createDb("memory://");
    await ensureSchema(dbHandle);
    eventBus = new InMemoryRunEventBus();
    storage = new InMemoryArtifactStorage();
    gateway = new FakeAgentGateway({ stepDelayMs: 5 });
  });

  afterEach(async () => {
    await eventBus.close();
    await dbHandle.close();
  });

  it("handles 12 concurrent runs and event streams across 4 users with exact usage_ledger settlement", async () => {
    const prevMaxConc = process.env.MAX_CONCURRENT_RUNS_PER_USER;
    process.env.MAX_CONCURRENT_RUNS_PER_USER = "10";

    try {
      const runtime = createWorkerRuntime({
        db: dbHandle.db,
        gateway,
        storage,
        eventBus,
      });

      const userIds = ["load_u1", "load_u2", "load_u3", "load_u4"];
      await dbHandle.db.insert(users).values(
        userIds.map((id) => ({
          id,
          name: `Load ${id}`,
          email: `${id}@example.com`,
          budgetLimitNanoUsd: 10_000_000_000, // $10.00
        })),
      );

      // 3 conversations per user = 12 independent conversations/runs
      const jobs: Array<{ userId: string; conversationId: string; idx: number }> = [];
      for (const userId of userIds) {
        for (let c = 0; c < 3; c += 1) {
          const conversationId = `conv_${userId}_${c}`;
          jobs.push({ userId, conversationId, idx: jobs.length });
        }
      }

      await dbHandle.db.insert(conversations).values(
        jobs.map((j) => ({
          id: j.conversationId,
          userId: j.userId,
          title: `Load Session ${j.idx}`,
        })),
      );

      const createdRuns = await Promise.all(
        jobs.map((j) =>
          createRunWithBudgetReservation(dbHandle.db, {
            userId: j.userId,
            conversationId: j.conversationId,
            requestBody: {
              prompt: `Minimalist product shot #${j.idx}`,
              idempotencyKey: `idem_load_${j.idx}_0001`,
            },
          }),
        ),
      );

      const eventCounts = new Map<string, number>();
      const unsubs = await Promise.all(
        createdRuns.map(({ run }) =>
          eventBus.subscribe(`run:${run.id}`, (ev) => {
            const parsed = ev as RunEvent;
            if (parsed.event === "run.snapshot") {
              eventCounts.set(run.id, (eventCounts.get(run.id) ?? 0) + 1);
            }
          }),
        ),
      );

      // Execute all 12 runs concurrently
      await Promise.all(
        createdRuns.map(({ run }) => runtime.processRunById(run.id)),
      );
      await Promise.all(unsubs.map((u) => u()));

      // Verify all 12 runs completed and streamed events
      const allRuns = await dbHandle.db.select().from(runs);
      expect(allRuns).toHaveLength(12);
      for (const r of allRuns) {
        expect(r.state).toBe("completed");
        expect(r.settledNanoUsd).toBe(40_000_000);
        expect(eventCounts.get(r.id) ?? 0).toBeGreaterThanOrEqual(3);
      }

      // Verify exact usage_ledger settlement per user (3 runs * 40_000_000 = 120_000_000)
      for (const userId of userIds) {
        const ledgerRows = await dbHandle.db
          .select()
          .from(usageLedger)
          .where(eq(usageLedger.userId, userId));

        const reserves = ledgerRows.filter((l) => l.entryType === "reserve");
        const settles = ledgerRows.filter((l) => l.entryType === "settle");
        expect(reserves).toHaveLength(3);
        expect(settles).toHaveLength(3);

        const totalReserved = reserves.reduce(
          (s, l) => s + Number(l.reservedNanoUsd),
          0,
        );
        const totalSettled = settles.reduce(
          (s, l) => s + Number(l.settledNanoUsd),
          0,
        );
        const totalReleased = settles.reduce(
          (s, l) => s + Number(l.releasedNanoUsd),
          0,
        );

        expect(totalSettled).toBe(120_000_000);
        expect(totalSettled + totalReleased).toBe(totalReserved);
      }
    } finally {
      if (prevMaxConc === undefined) {
        delete process.env.MAX_CONCURRENT_RUNS_PER_USER;
      } else {
        process.env.MAX_CONCURRENT_RUNS_PER_USER = prevMaxConc;
      }
    }
  });
});
