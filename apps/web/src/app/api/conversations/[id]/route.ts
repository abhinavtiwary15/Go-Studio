import { NextResponse } from "next/server";
import {
  and,
  artifacts,
  asc,
  assertOwnedConversation,
  eq,
  inputRequests,
  messages,
  runs,
} from "@repo/db";
import { requireSessionUser } from "@/lib/server/auth";
import { ensureDbReady } from "@/lib/server/db";
import { jsonError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireSessionUser(req);
    const { id } = await context.params;
    const db = await ensureDbReady();

    const conv = await assertOwnedConversation(db, id, user.id);

    const [msgRows, runRows, artifactRows, inputRows] = await Promise.all([
      db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, id),
            eq(messages.userId, user.id),
          ),
        )
        .orderBy(asc(messages.createdAt)),
      db
        .select()
        .from(runs)
        .where(and(eq(runs.conversationId, id), eq(runs.userId, user.id)))
        .orderBy(asc(runs.createdAt)),
      db
        .select()
        .from(artifacts)
        .where(
          and(
            eq(artifacts.conversationId, id),
            eq(artifacts.userId, user.id),
          ),
        )
        .orderBy(asc(artifacts.createdAt)),
      db
        .select()
        .from(inputRequests)
        .where(
          and(
            eq(inputRequests.conversationId, id),
            eq(inputRequests.userId, user.id),
          ),
        )
        .orderBy(asc(inputRequests.createdAt)),
    ]);

    return NextResponse.json({
      conversation: {
        id: conv.id,
        userId: conv.userId,
        projectId: conv.projectId,
        title: conv.title,
        falConversationId: conv.falConversationId,
        createdAt: conv.createdAt.toISOString(),
        updatedAt: conv.updatedAt.toISOString(),
      },
      messages: msgRows.map((m) => ({
        id: m.id,
        conversationId: m.conversationId,
        runId: m.runId,
        userId: m.userId,
        role: m.role,
        content: m.content,
        sequenceNumber: m.sequenceNumber,
        createdAt: m.createdAt.toISOString(),
      })),
      runs: runRows.map((r) => ({
        id: r.id,
        conversationId: r.conversationId,
        userId: r.userId,
        idempotencyKey: r.idempotencyKey,
        sequenceNumber: r.sequenceNumber,
        requestBody: r.requestBody,
        falResponseId: r.falResponseId,
        state: r.state,
        errorMessage: r.errorMessage,
        snapshot: r.snapshot,
        reservedNanoUsd: r.reservedNanoUsd,
        settledNanoUsd: r.settledNanoUsd,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        completedAt: r.completedAt ? r.completedAt.toISOString() : null,
      })),
      artifacts: artifactRows.map((a) => ({
        id: a.id,
        runId: a.runId,
        conversationId: a.conversationId,
        parentArtifactId: a.parentArtifactId,
        falArtifactId: a.falArtifactId,
        kind: a.kind,
        mediaType: a.mediaType,
        storageKey: a.storageKey,
        url: `/api/artifacts/${a.id}`,
        mimeType: a.mimeType,
        metadata: a.metadata,
        createdAt: a.createdAt.toISOString(),
      })),
      inputRequests: inputRows.map((ir) => ({
        id: ir.id,
        runId: ir.runId,
        conversationId: ir.conversationId,
        userId: ir.userId,
        falInputRequestId: ir.falInputRequestId,
        kind: ir.kind,
        status: ir.status,
        prompt: ir.prompt,
        payload: ir.payload,
        answer: ir.answer,
        expiresAt: ir.expiresAt ? ir.expiresAt.toISOString() : null,
        createdAt: ir.createdAt.toISOString(),
        answeredAt: ir.answeredAt ? ir.answeredAt.toISOString() : null,
      })),
    });
  } catch (err) {
    return jsonError(err);
  }
}
