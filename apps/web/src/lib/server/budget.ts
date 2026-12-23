import crypto from "node:crypto";
import {
  ACTIVE_RUN_STATES,
  type CreateRunRequest,
  DomainError,
  type GuestPolicyContext,
  type UsageSummaryResponse,
} from "@repo/domain";
import {
  and,
  type AppDatabase,
  auditLog,
  conversations,
  eq,
  gte,
  inArray,
  messages,
  runs,
  sql,
  usageLedger,
  users,
} from "@repo/db";
import { reserveGuestTrialAtomic } from "./guest";

const DEFAULT_RESERVATION_NANO_USD = 500_000_000; // $0.50
const DEFAULT_MAX_CONCURRENT_RUNS_PER_USER = 3;
const RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_RATE_LIMIT_RUNS_PER_MIN = 20;
const DEFAULT_RATE_LIMIT_UPLOADS_PER_MIN = 30;
const DEFAULT_RATE_LIMIT_ANSWERS_PER_MIN = 60;

export function isKillSwitchActive(): boolean {
  return (
    process.env.AGENT_KILL_SWITCH === "true" ||
    process.env.GENERATION_ENABLED === "false"
  );
}

export function getRunReservationNanoUsd(): number {
  const parsed = Number.parseInt(
    process.env.RUN_RESERVATION_NANO_USD ?? "",
    10,
  );
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : DEFAULT_RESERVATION_NANO_USD;
}

export function getMaxConcurrentRunsPerUser(): number {
  const parsed = Number.parseInt(
    process.env.MAX_CONCURRENT_RUNS_PER_USER ?? "",
    10,
  );
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : DEFAULT_MAX_CONCURRENT_RUNS_PER_USER;
}

function getPositiveIntEnv(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export async function checkDbRateLimit(
  db: AppDatabase,
  params: {
    userId: string;
    action: "run.created" | "upload.created" | "answer.submitted";
    maxPerMinute?: number;
  },
): Promise<void> {
  const defaultLimit =
    params.action === "run.created"
      ? getPositiveIntEnv(
          "RATE_LIMIT_RUNS_PER_MIN",
          DEFAULT_RATE_LIMIT_RUNS_PER_MIN,
        )
      : params.action === "upload.created"
        ? getPositiveIntEnv(
            "RATE_LIMIT_UPLOADS_PER_MIN",
            DEFAULT_RATE_LIMIT_UPLOADS_PER_MIN,
          )
        : getPositiveIntEnv(
            "RATE_LIMIT_ANSWERS_PER_MIN",
            DEFAULT_RATE_LIMIT_ANSWERS_PER_MIN,
          );

  const limit = params.maxPerMinute ?? defaultLimit;
  const windowStart = new Date(Date.now() - RATE_LIMIT_WINDOW_MS);

  const [row] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.userId, params.userId),
        eq(auditLog.action, params.action),
        gte(auditLog.createdAt, windowStart),
      ),
    );

  if (Number(row?.count ?? 0) >= limit) {
    throw new DomainError(
      "RATE_LIMITED",
      "Too many requests. Please wait a moment and try again.",
    );
  }
}

export async function recordRateLimitAudit(
  db: AppDatabase,
  params: {
    userId: string;
    action: "upload.created" | "answer.submitted";
    resourceType: string;
    resourceId?: string | null;
    metadata?: Record<string, unknown>;
    ipAddress?: string | null;
  },
): Promise<void> {
  await db.insert(auditLog).values({
    id: crypto.randomUUID(),
    userId: params.userId,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId ?? null,
    metadata: params.metadata ?? null,
    ipAddress: params.ipAddress ?? null,
    createdAt: new Date(),
  });
}

export async function getUserUsageSummary(
  db: AppDatabase,
  userId: string,
): Promise<UsageSummaryResponse> {
  const [userRow] = await db
    .select({ budgetLimitNanoUsd: users.budgetLimitNanoUsd })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!userRow) {
    throw new DomainError("NOT_FOUND", "User not found.");
  }

  const [agg] = await db
    .select({
      reservedNanoUsd: sql<number>`COALESCE(SUM(${usageLedger.reservedNanoUsd}), 0)`,
      settledNanoUsd: sql<number>`COALESCE(SUM(${usageLedger.settledNanoUsd}), 0)`,
      releasedNanoUsd: sql<number>`COALESCE(SUM(${usageLedger.releasedNanoUsd}), 0)`,
      unpricedRequestCount: sql<number>`COALESCE(SUM(${usageLedger.unpricedRequestCount}), 0)`,
    })
    .from(usageLedger)
    .where(eq(usageLedger.userId, userId));

  const reservedNanoUsd = Number(agg?.reservedNanoUsd ?? 0);
  const settledNanoUsd = Number(agg?.settledNanoUsd ?? 0);
  const releasedNanoUsd = Number(agg?.releasedNanoUsd ?? 0);
  const unpricedRequestCount = Number(agg?.unpricedRequestCount ?? 0);

  const activeReserved = Math.max(
    0,
    reservedNanoUsd - releasedNanoUsd - settledNanoUsd,
  );
  const committed = settledNanoUsd + activeReserved;
  const remainingNanoUsd = userRow.budgetLimitNanoUsd - committed;

  return {
    userId,
    budgetLimitNanoUsd: userRow.budgetLimitNanoUsd,
    reservedNanoUsd,
    settledNanoUsd,
    releasedNanoUsd,
    remainingNanoUsd,
    unpricedRequestCount,
  };
}

export interface CreateRunWithReservationResult {
  run: typeof runs.$inferSelect;
  deduplicated: boolean;
}

/**
 * Atomically checks global kill switch, DB-backed sliding-window rate limit,
 * idempotency, conversation ownership, 1-active-run-per-conversation lock,
 * per-user concurrency & budget, then persists the run, user message,
 * budget reservation, and audit log entry.
 */
export async function createRunWithBudgetReservation(
  db: AppDatabase,
  params: {
    userId: string;
    conversationId: string;
    requestBody: CreateRunRequest & GuestPolicyContext;
    ipAddress?: string | null;
    isGuest?: boolean;
    ipHash?: string;
  },
): Promise<CreateRunWithReservationResult> {
  if (isKillSwitchActive()) {
    throw new DomainError(
      "FORBIDDEN",
      "Generation is temporarily disabled by system administrator.",
    );
  }

  const reservationNanoUsd = params.isGuest ? 0 : getRunReservationNanoUsd();
  const maxConcurrent = getMaxConcurrentRunsPerUser();
  const storedRequestBody: CreateRunRequest & GuestPolicyContext = params.isGuest
    ? {
        ...params.requestBody,
        isGuest: true,
        allowVideo: false,
      }
    : params.requestBody;

  return await db.transaction(async (tx) => {
    const txDb = tx as unknown as AppDatabase;

    const [conv] = await tx
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.id, params.conversationId),
          eq(conversations.userId, params.userId),
        ),
      )
      .limit(1);

    if (!conv) {
      throw new DomainError("NOT_FOUND", "Conversation not found.");
    }

    // Idempotency check before rate/concurrency/budget gates
    const [existing] = await tx
      .select()
      .from(runs)
      .where(
        and(
          eq(runs.conversationId, params.conversationId),
          eq(runs.idempotencyKey, params.requestBody.idempotencyKey),
        ),
      )
      .limit(1);

    if (existing) {
      return { run: existing, deduplicated: true };
    }

    const runId = crypto.randomUUID();

    if (params.isGuest) {
      await reserveGuestTrialAtomic(txDb, {
        userId: params.userId,
        ipHash: params.ipHash ?? "unknown",
        runId,
      });
    } else {
      // DB-backed sliding-window rate limit
      await checkDbRateLimit(txDb, {
        userId: params.userId,
        action: "run.created",
      });
    }

    // Enforce 1 active run per conversation (ADR-001)
    const [activeInConv] = await tx
      .select({ id: runs.id })
      .from(runs)
      .where(
        and(
          eq(runs.conversationId, params.conversationId),
          inArray(runs.state, [...ACTIVE_RUN_STATES]),
        ),
      )
      .limit(1);

    if (activeInConv) {
      throw new DomainError(
        "ACTIVE_RUN_EXISTS",
        "Another run is already active in this conversation.",
      );
    }

    // Enforce per-user concurrent runs limit
    const [activeForUser] = await tx
      .select({ count: sql<number>`COUNT(*)` })
      .from(runs)
      .where(
        and(
          eq(runs.userId, params.userId),
          inArray(runs.state, [...ACTIVE_RUN_STATES]),
        ),
      );

    if (Number(activeForUser?.count ?? 0) >= maxConcurrent) {
      throw new DomainError(
        "RATE_LIMITED",
        `Maximum of ${maxConcurrent} concurrent runs reached.`,
      );
    }

    if (!params.isGuest) {
      // Check remaining budget
      const usage = await getUserUsageSummary(txDb, params.userId);
      if (usage.remainingNanoUsd < reservationNanoUsd) {
        throw new DomainError(
          "BUDGET_EXCEEDED",
          "Insufficient budget remaining to start a new run.",
          {
            details: {
              remainingNanoUsd: usage.remainingNanoUsd,
              requiredNanoUsd: reservationNanoUsd,
            },
          },
        );
      }
    }

    const now = new Date();

    const [createdRun] = await tx
      .insert(runs)
      .values({
        id: runId,
        conversationId: params.conversationId,
        userId: params.userId,
        idempotencyKey: params.requestBody.idempotencyKey,
        sequenceNumber: 0,
        requestBody: storedRequestBody,
        state: "created",
        reservedNanoUsd: reservationNanoUsd,
        settledNanoUsd: 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!createdRun) {
      throw new DomainError("INTERNAL_ERROR", "Failed to create run.");
    }

    await tx.insert(messages).values({
      id: crypto.randomUUID(),
      conversationId: params.conversationId,
      runId,
      userId: params.userId,
      role: "user",
      content: {
        text: params.requestBody.prompt,
        attachmentUrls: params.requestBody.attachmentUrls ?? [],
        parentArtifactId: params.requestBody.parentArtifactId ?? null,
        entityIds: params.requestBody.entityIds ?? [],
        directionControls: params.requestBody.directionControls ?? null,
      },
      sequenceNumber: 0,
      createdAt: now,
    });

    if (!conv.title) {
      const autoTitle = params.requestBody.prompt.slice(0, 80);
      await tx
        .update(conversations)
        .set({ title: autoTitle, updatedAt: now })
        .where(eq(conversations.id, params.conversationId));
    } else {
      await tx
        .update(conversations)
        .set({ updatedAt: now })
        .where(eq(conversations.id, params.conversationId));
    }

    await tx.insert(usageLedger).values({
      id: crypto.randomUUID(),
      userId: params.userId,
      runId,
      conversationId: params.conversationId,
      entryType: "reserve",
      reservedNanoUsd: reservationNanoUsd,
      settledNanoUsd: 0,
      releasedNanoUsd: 0,
      unpricedRequestCount: 0,
      note: "Run budget reservation",
      createdAt: now,
    });

    await tx.insert(auditLog).values({
      id: crypto.randomUUID(),
      userId: params.userId,
      action: "run.created",
      resourceType: "run",
      resourceId: runId,
      metadata: {
        conversationId: params.conversationId,
        reservedNanoUsd: reservationNanoUsd,
      },
      ipAddress: params.ipAddress ?? null,
      createdAt: now,
    });

    return { run: createdRun, deduplicated: false };
  });
}
