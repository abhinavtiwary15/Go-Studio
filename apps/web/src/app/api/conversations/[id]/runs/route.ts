import { NextResponse } from "next/server";
import { CreateRunRequestSchema, DomainError } from "@repo/domain";
import { assertOwnedArtifact, assertOwnedEntity } from "@repo/db";
import {
  assertSameOriginIfPresent,
  requireSessionUser,
} from "@/lib/server/auth";
import { createRunWithBudgetReservation } from "@/lib/server/budget";
import { ensureDbReady, triggerEmbeddedRun } from "@/lib/server/db";
import { hashClientIp, isExplicitVideoRequest } from "@/lib/server/guest";
import { getClientIp, jsonError, parseJsonBody } from "@/lib/server/http";
import { validateExternalUrl } from "@/lib/server/ssrf";

export const dynamic = "force-dynamic";

function isFirstPartyUploadUrl(rawUrl: string, reqUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const reqOrigin = new URL(reqUrl).origin;
    const authOrigin = process.env.BETTER_AUTH_URL
      ? new URL(process.env.BETTER_AUTH_URL).origin
      : null;
    if (
      (parsed.origin === reqOrigin || (authOrigin && parsed.origin === authOrigin)) &&
      parsed.pathname.startsWith("/api/uploads/")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOriginIfPresent(req);
    const user = await requireSessionUser(req);
    const { id: conversationId } = await context.params;
    const body = await parseJsonBody(req, CreateRunRequestSchema);
    const db = await ensureDbReady();

    if (user.isAnonymous) {
      if (body.parentArtifactId) {
        throw new DomainError(
          "GUEST_EDIT_REQUIRES_SIGNUP",
          "Sign up for a free account to edit results.",
        );
      }
      if (isExplicitVideoRequest(body.prompt, body.directionControls)) {
        throw new DomainError(
          "GUEST_VIDEO_BLOCKED",
          "Video generation requires a free account. Sign up to animate photos.",
        );
      }
    }

    if (body.attachmentUrls && body.attachmentUrls.length > 0) {
      for (const rawUrl of body.attachmentUrls) {
        if (!isFirstPartyUploadUrl(rawUrl, req.url)) {
          await validateExternalUrl(rawUrl);
        }
      }
    }

    if (body.parentArtifactId) {
      await assertOwnedArtifact(db, body.parentArtifactId, user.id);
    }

    if (body.entityIds && body.entityIds.length > 0) {
      for (const entityId of body.entityIds) {
        await assertOwnedEntity(db, entityId, user.id);
      }
    }

    const { run, deduplicated } = await createRunWithBudgetReservation(db, {
      userId: user.id,
      conversationId,
      requestBody: body,
      ipAddress: getClientIp(req),
      isGuest: user.isAnonymous,
      ipHash: user.isAnonymous ? hashClientIp(req) : undefined,
    });

    if (!deduplicated) {
      triggerEmbeddedRun(run.id);
    }

    if (!run) {
      throw new DomainError("INTERNAL_ERROR", "Run creation failed.");
    }

    return NextResponse.json(
      {
        runId: run.id,
        conversationId: run.conversationId,
        state: run.state,
        sequenceNumber: run.sequenceNumber,
        idempotencyKey: run.idempotencyKey,
        createdAt: run.createdAt.toISOString(),
      },
      { status: deduplicated ? 200 : 201 },
    );
  } catch (err) {
    return jsonError(err);
  }
}
