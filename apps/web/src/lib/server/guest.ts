import crypto from "node:crypto";
import type { DirectionControls } from "@repo/domain";
import { DomainError } from "@repo/domain";
import {
  and,
  type AppDatabase,
  eq,
  gte,
  guestRateEvents,
  guestTrials,
  isNull,
  lt,
  sql,
  users,
} from "@repo/db";
import { getAuthSecret } from "./auth";
import { isKillSwitchActive } from "./budget";
import { getClientIp } from "./http";

export const GUEST_MAX_ATTEMPTS = 3;
export const GUEST_MAX_SUCCESSFUL = 1;
export const GUEST_MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MiB

const DEFAULT_GUEST_DAILY_CAP = 100;
const DEFAULT_GUEST_IP_RATE_LIMIT_PER_HOUR = 5;
const ONE_HOUR_MS = 3_600_000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

const VIDEO_PROMPT_RE = /\b(video|animate|mp4|motion|clip)\b/i;

// In-process async mutex for single-process PGlite so concurrent anonymous
// requests cannot bypass the daily/IP COUNT(*) checks via TOCTOU.
let guestRateLockTail: Promise<void> = Promise.resolve();

async function withGuestRateLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = guestRateLockTail;
  let release!: () => void;
  guestRateLockTail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

export function isGuestTrialEnabled(): boolean {
  return process.env.GUEST_TRIAL_ENABLED !== "false";
}

export function getGuestDailyCap(): number {
  const parsed = Number.parseInt(process.env.GUEST_DAILY_CAP ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : DEFAULT_GUEST_DAILY_CAP;
}

export function getGuestIpRateLimitPerHour(): number {
  const parsed = Number.parseInt(
    process.env.GUEST_IP_RATE_LIMIT_PER_HOUR ?? "",
    10,
  );
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : DEFAULT_GUEST_IP_RATE_LIMIT_PER_HOUR;
}

/**
 * Delegates to the unified getClientIp helper (rightmost hop when
 * TRUST_PROXY === "true", otherwise "127.0.0.1").
 */
export function getGuestClientIp(req: Request): string {
  return getClientIp(req);
}

export function hashIp(ip: string): string {
  return crypto.createHmac("sha256", getAuthSecret()).update(ip).digest("hex");
}

export function hashClientIp(req: Request): string {
  return hashIp(getGuestClientIp(req));
}

export function isExplicitVideoRequest(
  prompt: string,
  directionControls?: DirectionControls,
): boolean {
  if (directionControls?.duration !== undefined) return true;
  if (directionControls?.generateAudio === true) return true;
  return VIDEO_PROMPT_RE.test(prompt);
}

export async function getGuestTrialStatus(db: AppDatabase, userId: string) {
  const [row] = await db
    .select()
    .from(guestTrials)
    .where(eq(guestTrials.userId, userId))
    .limit(1);

  const attemptsUsed = row?.attemptsUsed ?? 0;
  const successfulTrials = row?.successfulTrials ?? 0;
  const hasActiveRun = Boolean(row?.activeTrialRunId);

  return {
    attemptsUsed,
    maxAttempts: GUEST_MAX_ATTEMPTS,
    successfulTrials,
    maxSuccessful: GUEST_MAX_SUCCESSFUL,
    canRun:
      isGuestTrialEnabled() &&
      successfulTrials < GUEST_MAX_SUCCESSFUL &&
      attemptsUsed < GUEST_MAX_ATTEMPTS &&
      !hasActiveRun,
  };
}

/**
 * Atomically enforces guest daily cap, IP hourly rate limit, and per-guest
 * trial quota. Serialized via an advisory lock on Postgres (or an in-process
 * mutex on PGlite) to prevent TOCTOU races across concurrent anonymous users.
 */
export async function reserveGuestTrialAtomic(
  db: AppDatabase,
  params: {
    userId: string;
    ipHash: string;
    runId: string;
  },
): Promise<void> {
  if (!isGuestTrialEnabled()) {
    throw new DomainError(
      "FORBIDDEN",
      "Guest trials are currently disabled. Please sign up for a free account.",
    );
  }
  if (isKillSwitchActive()) {
    throw new DomainError(
      "FORBIDDEN",
      "Generation is temporarily disabled by system administrator.",
    );
  }

  return await withGuestRateLock(async () => {
    const dbUrl = process.env.DATABASE_URL ?? "";
    if (dbUrl.startsWith("postgres://") || dbUrl.startsWith("postgresql://")) {
      await db.execute(sql`SELECT pg_advisory_xact_lock(hashtext('guest_rate_limit'))`);
    }

    const now = new Date();
    const dayKey = now.toISOString().slice(0, 10);
    const oneHourAgo = new Date(now.getTime() - ONE_HOUR_MS);
    const dailyCap = getGuestDailyCap();
    const ipLimit = getGuestIpRateLimitPerHour();

    const [dailyRow] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(guestRateEvents)
      .where(
        and(
          eq(guestRateEvents.dayKey, dayKey),
          eq(guestRateEvents.eventType, "guest_run"),
        ),
      );

    if (Number(dailyRow?.count ?? 0) >= dailyCap) {
      throw new DomainError(
        "GUEST_DAILY_CAP_REACHED",
        "Daily guest trial capacity has been reached. Sign up for a free account to continue.",
      );
    }

    const [ipRow] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(guestRateEvents)
      .where(
        and(
          eq(guestRateEvents.ipHash, params.ipHash),
          eq(guestRateEvents.eventType, "guest_run"),
          gte(guestRateEvents.createdAt, oneHourAgo),
        ),
      );

    if (Number(ipRow?.count ?? 0) >= ipLimit) {
      throw new DomainError(
        "RATE_LIMITED",
        "Too many guest trials from this network. Please sign up for a free account or try again later.",
      );
    }

    await db
      .insert(guestTrials)
      .values({
        userId: params.userId,
        attemptsUsed: 0,
        successfulTrials: 0,
        activeTrialRunId: null,
        createdAt: now,
        updatedAt: now,
        expiresAt: new Date(now.getTime() + TWENTY_FOUR_HOURS_MS),
      })
      .onConflictDoNothing();

    const [updated] = await db
      .update(guestTrials)
      .set({
        attemptsUsed: sql`${guestTrials.attemptsUsed} + 1`,
        activeTrialRunId: params.runId,
        updatedAt: now,
      })
      .where(
        and(
          eq(guestTrials.userId, params.userId),
          eq(guestTrials.successfulTrials, 0),
          lt(guestTrials.attemptsUsed, GUEST_MAX_ATTEMPTS),
          isNull(guestTrials.activeTrialRunId),
        ),
      )
      .returning();

    if (!updated) {
      throw new DomainError(
        "GUEST_TRIAL_EXHAUSTED",
        "Your free guest trial has been used. Sign up for a free account to continue creating.",
      );
    }

    await db.insert(guestRateEvents).values({
      id: crypto.randomUUID(),
      ipHash: params.ipHash,
      dayKey,
      eventType: "guest_run",
      createdAt: now,
    });
  });
}

export async function checkAndRecordGuestUploadRate(
  db: AppDatabase,
  ipHash: string,
): Promise<void> {
  return await withGuestRateLock(async () => {
    const now = new Date();
    const dayKey = now.toISOString().slice(0, 10);
    const oneHourAgo = new Date(now.getTime() - ONE_HOUR_MS);
    const maxUploadsPerHour = getGuestIpRateLimitPerHour() * 2;

    const [ipRow] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(guestRateEvents)
      .where(
        and(
          eq(guestRateEvents.ipHash, ipHash),
          eq(guestRateEvents.eventType, "guest_upload"),
          gte(guestRateEvents.createdAt, oneHourAgo),
        ),
      );

    if (Number(ipRow?.count ?? 0) >= maxUploadsPerHour) {
      throw new DomainError(
        "RATE_LIMITED",
        "Too many guest uploads from this network. Please sign up for a free account.",
      );
    }

    await db.insert(guestRateEvents).values({
      id: crypto.randomUUID(),
      ipHash,
      dayKey,
      eventType: "guest_upload",
      createdAt: now,
    });
  });
}

/**
 * Deletes unclaimed anonymous users older than 24 hours.
 * Cascading FKs remove their sessions, conversations, runs, and guest_trials,
 * while guest_rate_events (no user FK) are preserved for IP/daily caps.
 */
export async function cleanupExpiredGuests(
  db: AppDatabase,
  now: Date = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - TWENTY_FOUR_HOURS_MS);
  const deleted = await db
    .delete(users)
    .where(and(eq(users.isAnonymous, true), lt(users.createdAt, cutoff)))
    .returning({ id: users.id });
  return deleted.length;
}
