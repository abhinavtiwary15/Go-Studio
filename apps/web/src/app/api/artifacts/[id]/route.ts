import { DomainError } from "@repo/domain";
import { assertOwnedArtifact } from "@repo/db";
import { requireSessionUser } from "@/lib/server/auth";
import { ensureDbReady, getStorage } from "@/lib/server/db";
import { jsonError } from "@/lib/server/http";
import { validateExternalUrl } from "@/lib/server/ssrf";

export const dynamic = "force-dynamic";

const MAX_ARTIFACT_PROXY_BYTES = 50 * 1024 * 1024; // 50 MiB
const UPSTREAM_FETCH_TIMEOUT_MS = 15_000;

async function readResponseWithByteLimit(
  res: Response,
  maxBytes: number,
): Promise<Buffer> {
  const contentLengthHeader = res.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new DomainError(
        "PAYLOAD_TOO_LARGE",
        "Upstream artifact exceeds maximum allowed size.",
      );
    }
  }

  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) {
      throw new DomainError(
        "PAYLOAD_TOO_LARGE",
        "Upstream artifact exceeds maximum allowed size.",
      );
    }
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new DomainError(
        "PAYLOAD_TOO_LARGE",
        "Upstream artifact exceeds maximum allowed size.",
      );
    }
    chunks.push(value);
  }

  return Buffer.concat(chunks, total);
}

function parseDataUrl(
  dataUrl: string,
): { mimeType: string; body: Buffer } | null {
  const match = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(dataUrl);
  if (!match) return null;
  const mimeType = match[1] ?? "application/octet-stream";
  const isBase64 = Boolean(match[2]);
  const payload = match[3] ?? "";
  const body = isBase64
    ? Buffer.from(payload, "base64")
    : Buffer.from(decodeURIComponent(payload), "utf8");
  return { mimeType, body };
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireSessionUser(req);
    const { id } = await context.params;
    const db = await ensureDbReady();
    const artifact = await assertOwnedArtifact(db, id, user.id);

    const url = new URL(req.url);
    const forceDownload = url.searchParams.get("download") === "1";

    let body: Buffer;
    let contentType = artifact.mimeType ?? "application/octet-stream";

    if (artifact.storageKey) {
      const storage = getStorage();
      const stored = await storage.getObject(artifact.storageKey);
      if (!stored) {
        throw new DomainError("NOT_FOUND", "Artifact file not found.");
      }
      body = stored.body;
      contentType = stored.contentType;
    } else if (artifact.sourceUrl?.startsWith("data:")) {
      const parsed = parseDataUrl(artifact.sourceUrl);
      if (!parsed) {
        throw new DomainError("NOT_FOUND", "Invalid artifact data.");
      }
      body = parsed.body;
      contentType = parsed.mimeType;
    } else if (artifact.sourceUrl) {
      let currentUrl = artifact.sourceUrl;
      let upstream: Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        await validateExternalUrl(currentUrl);
        const res = await fetch(currentUrl, {
          redirect: "manual",
          signal: AbortSignal.timeout(UPSTREAM_FETCH_TIMEOUT_MS),
        });
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get("location");
          if (!location) break;
          currentUrl = new URL(location, currentUrl).toString();
          continue;
        }
        upstream = res;
        break;
      }
      if (!upstream || !upstream.ok) {
        throw new DomainError(
          "UPSTREAM_ERROR",
          "Failed to retrieve artifact media.",
        );
      }
      body = await readResponseWithByteLimit(
        upstream,
        MAX_ARTIFACT_PROXY_BYTES,
      );
      contentType = upstream.headers.get("content-type") ?? contentType;
    } else {
      throw new DomainError("NOT_FOUND", "Artifact has no media content.");
    }

    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "Content-Length": String(body.length),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    };

    // Never allow inline SVG script execution
    if (contentType.includes("svg") || forceDownload) {
      const ext = contentType.split("/")[1]?.split("+")[0] ?? "bin";
      headers["Content-Disposition"] =
        `attachment; filename="artifact-${artifact.id}.${ext}"`;
    }

    return new Response(new Uint8Array(body), { headers });
  } catch (err) {
    return jsonError(err);
  }
}
