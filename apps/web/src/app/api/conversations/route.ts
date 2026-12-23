import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  CreateConversationRequestSchema,
  DomainError,
} from "@repo/domain";
import { conversations, desc, eq, getOwnedProject } from "@repo/db";
import {
  assertSameOriginIfPresent,
  requireSessionUser,
} from "@/lib/server/auth";
import { ensureDbReady } from "@/lib/server/db";
import { jsonError, parseJsonBody } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const user = await requireSessionUser(req);
    const db = await ensureDbReady();

    const rows = await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, user.id))
      .orderBy(desc(conversations.updatedAt));

    return NextResponse.json({
      conversations: rows.map((row) => ({
        id: row.id,
        userId: row.userId,
        projectId: row.projectId,
        title: row.title,
        falConversationId: row.falConversationId,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
    });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOriginIfPresent(req);
    const user = await requireSessionUser(req);
    const body = await parseJsonBody(req, CreateConversationRequestSchema);
    const db = await ensureDbReady();

    if (body.projectId) {
      const project = await getOwnedProject(db, body.projectId, user.id);
      if (!project) {
        throw new DomainError("NOT_FOUND", "Project not found.");
      }
    }

    const now = new Date();
    const id = crypto.randomUUID();

    const [created] = await db
      .insert(conversations)
      .values({
        id,
        userId: user.id,
        projectId: body.projectId ?? null,
        title: body.title ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!created) {
      throw new DomainError("INTERNAL_ERROR", "Failed to create conversation.");
    }

    return NextResponse.json(
      {
        id: created.id,
        userId: created.userId,
        projectId: created.projectId,
        title: created.title,
        falConversationId: created.falConversationId,
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (err) {
    return jsonError(err);
  }
}
