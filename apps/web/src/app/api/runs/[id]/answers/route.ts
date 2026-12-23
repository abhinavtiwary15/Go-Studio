import { NextResponse } from "next/server";
import { DomainError, SubmitAnswerRequestSchema } from "@repo/domain";
import { and, assertOwnedRun, eq, inputRequests, or } from "@repo/db";
import {
  assertSameOriginIfPresent,
  requireSessionUser,
} from "@/lib/server/auth";
import { checkDbRateLimit, recordRateLimitAudit } from "@/lib/server/budget";
import { ensureDbReady, triggerEmbeddedAnswer } from "@/lib/server/db";
import { getClientIp, jsonError, parseJsonBody } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOriginIfPresent(req);
    const user = await requireSessionUser(req);
    const { id: runId } = await context.params;
    const body = await parseJsonBody(req, SubmitAnswerRequestSchema);
    const db = await ensureDbReady();

    await checkDbRateLimit(db, {
      userId: user.id,
      action: "answer.submitted",
    });

    const run = await assertOwnedRun(db, runId, user.id);

    const [inputReq] = await db
      .select()
      .from(inputRequests)
      .where(
        and(
          or(
            eq(inputRequests.id, body.inputRequestId),
            eq(inputRequests.falInputRequestId, body.inputRequestId),
          ),
          eq(inputRequests.runId, runId),
          eq(inputRequests.userId, user.id),
        ),
      )
      .limit(1);

    if (!inputReq) {
      throw new DomainError("NOT_FOUND", "Input request not found.");
    }

    // Idempotent replay check
    if (
      inputReq.idempotencyKey === body.idempotencyKey &&
      (inputReq.status === "answered" || inputReq.status === "rejected")
    ) {
      return NextResponse.json({
        runId,
        inputRequestId: inputReq.id,
        status: inputReq.status,
        runState: run.state,
      });
    }

    if (inputReq.status !== "pending") {
      throw new DomainError(
        "INVALID_STATE_TRANSITION",
        `Input request is already '${inputReq.status}'.`,
      );
    }

    const nextStatus =
      body.answer.kind === "approval" && body.answer.decision === "reject"
        ? "rejected"
        : "answered";

    const [updatedInputReq] = await db
      .update(inputRequests)
      .set({
        status: nextStatus,
        answer: body.answer,
        idempotencyKey: body.idempotencyKey,
        answeredAt: new Date(),
      })
      .where(
        and(
          eq(inputRequests.id, inputReq.id),
          eq(inputRequests.status, "pending"),
        ),
      )
      .returning();

    if (!updatedInputReq) {
      throw new DomainError(
        "INVALID_STATE_TRANSITION",
        "Input request is no longer pending.",
      );
    }

    await recordRateLimitAudit(db, {
      userId: user.id,
      action: "answer.submitted",
      resourceType: "input_request",
      resourceId: inputReq.id,
      metadata: { runId, status: nextStatus },
      ipAddress: getClientIp(req),
    });

    triggerEmbeddedAnswer({
      runId,
      inputRequestId: inputReq.id,
      answer: body.answer,
      idempotencyKey: body.idempotencyKey,
    });

    return NextResponse.json({
      runId,
      inputRequestId: inputReq.id,
      status: nextStatus,
      runState: run.state,
    });
  } catch (err) {
    return jsonError(err);
  }
}
