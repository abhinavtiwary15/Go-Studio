import { NextResponse } from "next/server";
import { desc, eq, usageLedger } from "@repo/db";
import { requireSessionUser } from "@/lib/server/auth";
import { getUserUsageSummary } from "@/lib/server/budget";
import { ensureDbReady } from "@/lib/server/db";
import { getGuestTrialStatus } from "@/lib/server/guest";
import { jsonError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const user = await requireSessionUser(req);
    const db = await ensureDbReady();

    if (user.isAnonymous) {
      const [summary, guestTrial] = await Promise.all([
        getUserUsageSummary(db, user.id),
        getGuestTrialStatus(db, user.id),
      ]);

      return NextResponse.json({
        ...summary,
        isGuest: true,
        guestTrial,
        entries: [],
      });
    }

    const [summary, entryRows] = await Promise.all([
      getUserUsageSummary(db, user.id),
      db
        .select()
        .from(usageLedger)
        .where(eq(usageLedger.userId, user.id))
        .orderBy(desc(usageLedger.createdAt))
        .limit(25),
    ]);

    return NextResponse.json({
      ...summary,
      isGuest: false,
      entries: entryRows.map((entry) => ({
        id: entry.id,
        runId: entry.runId,
        conversationId: entry.conversationId,
        entryType: entry.entryType,
        reservedNanoUsd: entry.reservedNanoUsd,
        settledNanoUsd: entry.settledNanoUsd,
        releasedNanoUsd: entry.releasedNanoUsd,
        unpricedRequestCount: entry.unpricedRequestCount,
        note: entry.note,
        createdAt: entry.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return jsonError(err);
  }
}
