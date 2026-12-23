import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { DomainError } from "@repo/domain";
import {
  assertSameOriginIfPresent,
  requireSessionUser,
} from "@/lib/server/auth";
import { checkDbRateLimit, recordRateLimitAudit } from "@/lib/server/budget";
import { ensureDbReady, getStorage } from "@/lib/server/db";
import {
  checkAndRecordGuestUploadRate,
  GUEST_MAX_IMAGE_UPLOAD_BYTES,
  hashClientIp,
} from "@/lib/server/guest";
import { getClientIp, jsonError } from "@/lib/server/http";
import {
  MAX_VIDEO_UPLOAD_BYTES,
  validateAndSanitizeUpload,
} from "@/lib/server/uploads";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    assertSameOriginIfPresent(req);
    const user = await requireSessionUser(req);
    const db = await ensureDbReady();

    if (user.isAnonymous) {
      await checkAndRecordGuestUploadRate(db, hashClientIp(req));
    } else {
      await checkDbRateLimit(db, {
        userId: user.id,
        action: "upload.created",
      });
    }

    const formData = await req.formData();
    const fileEntry = formData.get("file");

    if (!(fileEntry instanceof File)) {
      throw new DomainError(
        "VALIDATION_ERROR",
        "Missing 'file' field in multipart form data.",
      );
    }

    // Check declared size BEFORE buffering the entire upload into memory.
    const maxPreBufferBytes = user.isAnonymous
      ? GUEST_MAX_IMAGE_UPLOAD_BYTES
      : MAX_VIDEO_UPLOAD_BYTES;
    if (fileEntry.size > maxPreBufferBytes) {
      throw new DomainError(
        "PAYLOAD_TOO_LARGE",
        user.isAnonymous
          ? "Guest uploads are limited to 5 MiB. Sign up for a free account for larger uploads."
          : `Upload exceeds maximum size of ${MAX_VIDEO_UPLOAD_BYTES / (1024 * 1024)} MiB.`,
      );
    }

    const rawBuffer = Buffer.from(await fileEntry.arrayBuffer());
    if (user.isAnonymous && rawBuffer.length > GUEST_MAX_IMAGE_UPLOAD_BYTES) {
      throw new DomainError(
        "PAYLOAD_TOO_LARGE",
        "Guest uploads are limited to 5 MiB. Sign up for a free account for larger uploads.",
      );
    }

    const sanitized = await validateAndSanitizeUpload(rawBuffer);
    if (user.isAnonymous && sanitized.mimeType === "video/mp4") {
      throw new DomainError(
        "GUEST_VIDEO_BLOCKED",
        "Video uploads require a free account. Sign up to animate or upload videos.",
      );
    }
    if (user.isAnonymous && sanitized.sizeBytes > GUEST_MAX_IMAGE_UPLOAD_BYTES) {
      throw new DomainError(
        "PAYLOAD_TOO_LARGE",
        "Guest uploads are limited to 5 MiB. Sign up for a free account for larger uploads.",
      );
    }

    const uploadId = crypto.randomUUID();
    const storageKey = `uploads/${user.id}/${uploadId}.${sanitized.extension}`;
    const storage = getStorage();

    await storage.putObject(storageKey, sanitized.buffer, {
      contentType: sanitized.mimeType,
    });

    await recordRateLimitAudit(db, {
      userId: user.id,
      action: "upload.created",
      resourceType: "upload",
      resourceId: uploadId,
      metadata: {
        mimeType: sanitized.mimeType,
        sizeBytes: sanitized.sizeBytes,
      },
      ipAddress: getClientIp(req),
    });

    const signedOrProxy = storage.getSignedOrProxyUrl(storageKey, {
      proxyPath: `/api/uploads/${storageKey}`,
    });
    const fullUrl = signedOrProxy.startsWith("http")
      ? signedOrProxy
      : new URL(signedOrProxy, req.url).toString();

    return NextResponse.json(
      {
        uploadId,
        url: fullUrl,
        mimeType: sanitized.mimeType,
        sizeBytes: sanitized.sizeBytes,
      },
      { status: 201 },
    );
  } catch (err) {
    return jsonError(err);
  }
}
