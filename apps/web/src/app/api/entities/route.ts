import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { CreateEntityRequestSchema, DomainError } from "@repo/domain";
import {
  and,
  assertOwnedArtifact,
  desc,
  eq,
  getOwnedProject,
  worldEntities,
} from "@repo/db";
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
      .from(worldEntities)
      .where(eq(worldEntities.userId, user.id))
      .orderBy(desc(worldEntities.updatedAt));

    return NextResponse.json({
      entities: rows.map((e) => ({
        id: e.id,
        userId: e.userId,
        projectId: e.projectId,
        type: e.type,
        name: e.name,
        handle: e.handle,
        description: e.description,
        falLibraryId: e.falLibraryId,
        referenceArtifactId: e.referenceArtifactId,
        metadata: e.metadata,
        createdAt: e.createdAt.toISOString(),
        updatedAt: e.updatedAt.toISOString(),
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
    if (user.isAnonymous) {
      throw new DomainError(
        "FORBIDDEN",
        "Sign up for a free account to save world entities.",
      );
    }
    const body = await parseJsonBody(req, CreateEntityRequestSchema);
    const db = await ensureDbReady();

    if (body.projectId) {
      const project = await getOwnedProject(db, body.projectId, user.id);
      if (!project) {
        throw new DomainError("NOT_FOUND", "Project not found.");
      }
    }

    if (body.referenceArtifactId) {
      await assertOwnedArtifact(db, body.referenceArtifactId, user.id);
    }

    const [existingHandle] = await db
      .select({ id: worldEntities.id })
      .from(worldEntities)
      .where(
        and(
          eq(worldEntities.userId, user.id),
          eq(worldEntities.handle, body.handle),
        ),
      )
      .limit(1);

    if (existingHandle) {
      throw new DomainError(
        "CONFLICT",
        `An entity with handle '@${body.handle}' already exists.`,
      );
    }

    const now = new Date();
    const [created] = await db
      .insert(worldEntities)
      .values({
        id: crypto.randomUUID(),
        userId: user.id,
        projectId: body.projectId ?? null,
        type: body.type,
        name: body.name,
        handle: body.handle,
        description: body.description ?? null,
        referenceArtifactId: body.referenceArtifactId ?? null,
        metadata: body.metadata ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!created) {
      throw new DomainError("INTERNAL_ERROR", "Failed to create entity.");
    }

    return NextResponse.json(
      {
        id: created.id,
        userId: created.userId,
        projectId: created.projectId,
        type: created.type,
        name: created.name,
        handle: created.handle,
        description: created.description,
        falLibraryId: created.falLibraryId,
        referenceArtifactId: created.referenceArtifactId,
        metadata: created.metadata,
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (err) {
    return jsonError(err);
  }
}
