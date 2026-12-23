import { DomainError } from "@repo/domain";
import { requireSessionUser } from "@/lib/server/auth";
import { getStorage } from "@/lib/server/db";
import { jsonError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ key: string[] }> },
) {
  try {
    const user = await requireSessionUser(req);
    const { key } = await context.params;
    const storageKey = key.join("/");

    // Enforce strict user ownership on uploaded objects
    if (!storageKey.startsWith(`uploads/${user.id}/`)) {
      throw new DomainError("NOT_FOUND", "Upload not found.");
    }

    const storage = getStorage();
    const obj = await storage.getObject(storageKey);
    if (!obj) {
      throw new DomainError("NOT_FOUND", "Upload not found.");
    }

    return new Response(new Uint8Array(obj.body), {
      headers: {
        "Content-Type": obj.contentType,
        "Content-Length": String(obj.body.length),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
