import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { DomainError } from "@repo/domain";
import { assertOwnedRun } from "@repo/db";
import {
  assertSameOriginIfPresent,
  requireSessionUser,
} from "@/lib/server/auth";
import { createRunWithBudgetReservation } from "@/lib/server/budget";
import { ensureDbReady, triggerEmbeddedRun } from "@/lib/server/db";
import { hashClientIp, isExplicitVideoRequest } from "@/lib/server/guest";
import { getClientIp, jsonError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOriginIfPresent(req);
    const user = await requireSessionUser(req);
    const { id: runId } = await context.params;
    const db = await ensureDbReady();

    const failedRun = await assertOwnedRun(db, runId, user.id);
    if (
      failedRun.state !== "failed" &&
      failedRun.state !== "incomplete" &&
      failedRun.state !== "cancelled"
    ) {
      throw new DomainError(
        "INVALID_STATE_TRANSITION",
        `Only failed, incomplete, or cancelled runs can be retried (current state: '${failedRun.state}').`,
      );
    }

    if (user.isAnonymous) {
      if (failedRun.requestBody.parentArtifactId) {
        throw new DomainError(
          "GUEST_EDIT_REQUIRES_SIGNUP",
          "Sign up for a free account to edit results.",
        );
      }
      if (
        isExplicitVideoRequest(
          failedRun.requestBody.prompt,
          failedRun.requestBody.directionControls,
        )
      ) {
        throw new DomainError(
          "GUEST_VIDEO_BLOCKED",
          "Video generation requires a free account. Sign up to animate photos.",
        );
      }
    }

    const { run } = await createRunWithBudgetReservation(db, {
      userId: user.id,
      conversationId: failedRun.conversationId,
      requestBody: {
        ...failedRun.requestBody,
        idempotencyKey: crypto.randomUUID(),
      },
      ipAddress: getClientIp(req),
      isGuest: user.isAnonymous,
      ipHash: user.isAnonymous ? hashClientIp(req) : undefined,
    });

    triggerEmbeddedRun(run.id);

    return NextResponse.json(
      {
        runId: run.id,
        conversationId: run.conversationId,
        state: run.state,
        sequenceNumber: run.sequenceNumber,
        idempotencyKey: run.idempotencyKey,
        createdAt: run.createdAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (err) {
    return jsonError(err);
  }
}
