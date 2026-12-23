import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  CancelRunRequestSchema,
  DomainError,
  isTerminalRunState,
  transitionRunState,
} from "@repo/domain";
import {
  and,
  assertOwnedRun,
  conversations,
  eq,
  runs,
  usageLedger,
} from "@repo/db";
import {
  assertSameOriginIfPresent,
  requireSessionUser,
} from "@/lib/server/auth";
import {
  ensureDbReady,
  getAgentGateway,
  getEmbeddedWorker,
  getEventBus,
  triggerEmbeddedCancel,
} from "@/lib/server/db";
import { logger } from "@/lib/server/logger";
import { jsonError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOriginIfPresent(req);
    const user = await requireSessionUser(req);
    const { id: runId } = await context.params;

    // Optional JSON body
    const text = await req.text();
    if (text.trim()) {
      const parsed = CancelRunRequestSchema.safeParse(JSON.parse(text));
      if (!parsed.success) {
        throw new DomainError("VALIDATION_ERROR", "Invalid cancel payload.");
      }
    }

    const db = await ensureDbReady();
    const run = await assertOwnedRun(db, runId, user.id);

    if (isTerminalRunState(run.state)) {
      throw new DomainError(
        "INVALID_STATE_TRANSITION",
        `Cannot cancel run in terminal state '${run.state}'.`,
      );
    }

    const now = new Date();
    const nextState =
      run.state === "created"
        ? transitionRunState(run.state, "cancelled")
        : transitionRunState(run.state, "cancelling");

    const updatedRun = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(runs)
        .set({
          state: nextState,
          updatedAt: now,
          ...(nextState === "cancelled" ? { completedAt: now } : {}),
        })
        .where(and(eq(runs.id, runId), eq(runs.state, run.state)))
        .returning();

      if (!updated) {
        return null;
      }

      if (nextState === "cancelled" && run.reservedNanoUsd > 0) {
        const [existingRelease] = await tx
          .select({ id: usageLedger.id })
          .from(usageLedger)
          .where(
            and(
              eq(usageLedger.runId, runId),
              eq(usageLedger.entryType, "release"),
            ),
          )
          .limit(1);

        if (!existingRelease) {
          await tx.insert(usageLedger).values({
            id: crypto.randomUUID(),
            userId: user.id,
            runId,
            conversationId: run.conversationId,
            entryType: "release",
            reservedNanoUsd: 0,
            settledNanoUsd: 0,
            releasedNanoUsd: run.reservedNanoUsd,
            unpricedRequestCount: 0,
            note: "Released reservation on pre-submission cancel",
            createdAt: now,
          });
        }
      }

      return updated;
    });

    if (!updatedRun) {
      throw new DomainError(
        "INVALID_STATE_TRANSITION",
        "Run state changed concurrently; please refresh.",
      );
    }

    const embeddedWorker = getEmbeddedWorker();
    if (nextState === "cancelling" && embeddedWorker) {
      triggerEmbeddedCancel(runId);
    } else if (run.falResponseId) {
      const [conv] = await db
        .select({ falConversationId: conversations.falConversationId })
        .from(conversations)
        .where(eq(conversations.id, run.conversationId))
        .limit(1);

      const gateway = getAgentGateway();
      try {
        await gateway.cancel({
          runId,
          conversationId: run.conversationId,
          falResponseId: run.falResponseId,
          falConversationId: conv?.falConversationId ?? null,
        });
      } catch (err) {
        logger.warn({
          event: "run.cancel_gateway_warning",
          runId,
          error: err,
        });
      }
    }

    const eventBus = getEventBus();
    await eventBus.publish(`run:${runId}`, {
      event: "run.state",
      data: {
        runId,
        state: nextState,
        sequenceNumber: run.sequenceNumber,
        updatedAt: now.toISOString(),
      },
    });

    return NextResponse.json({
      runId,
      state: nextState,
      updatedAt: now.toISOString(),
    });
  } catch (err) {
    return jsonError(err);
  }
}
