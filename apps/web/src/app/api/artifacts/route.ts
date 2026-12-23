import { NextResponse } from "next/server";
import { DomainError } from "@repo/domain";
import { artifacts, desc, eq } from "@repo/db";
import { requireSessionUser } from "@/lib/server/auth";
import { ensureDbReady } from "@/lib/server/db";
import { jsonError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const user = await requireSessionUser(req);
    if (user.isAnonymous) {
      throw new DomainError(
        "FORBIDDEN",
        "Sign up for a free account to access the Asset Library.",
      );
    }
    const db = await ensureDbReady();

    const rows = await db
      .select()
      .from(artifacts)
      .where(eq(artifacts.userId, user.id))
      .orderBy(desc(artifacts.createdAt))
      .limit(100);

    return NextResponse.json({
      artifacts: rows.map((a) => ({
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
    });
  } catch (err) {
    return jsonError(err);
  }
}
