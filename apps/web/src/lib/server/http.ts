import { NextResponse } from "next/server";
import { DomainError, toApiErrorResponse } from "@repo/domain";
import { logger } from "./logger";

export interface ParseSchema<T> {
  safeParse(
    data: unknown,
  ):
    | { success: true; data: T }
    | { success: false; error: { flatten(): unknown } };
}

export function jsonError(err: unknown): NextResponse {
  if (err instanceof DomainError) {
    const { statusCode, body } = toApiErrorResponse(err);
    return NextResponse.json(body, { status: statusCode });
  }
  logger.error({
    event: "api.unhandled_error",
    error: err,
  });
  const { statusCode, body } = toApiErrorResponse(err);
  return NextResponse.json(body, { status: statusCode });
}

export async function parseJsonBody<T>(
  req: Request,
  schema: ParseSchema<T>,
): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new DomainError("VALIDATION_ERROR", "Invalid JSON request body.");
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new DomainError("VALIDATION_ERROR", "Request validation failed.", {
      details: { issues: parsed.error.flatten() },
    });
  }

  return parsed.data;
}

/**
 * Extracts client IP safely. Only trusts X-Forwarded-For / X-Real-IP when
 * TRUST_PROXY === "true", and uses the rightmost non-empty hop (closest proxy,
 * e.g. Render) to prevent client-spoofed leftmost entries.
 */
export function getClientIp(req: Request): string {
  if (process.env.TRUST_PROXY === "true") {
    const forwarded = req.headers.get("x-forwarded-for");
    if (forwarded) {
      const hops = forwarded
        .split(",")
        .map((h) => h.trim())
        .filter(Boolean);
      const rightmost = hops[hops.length - 1];
      if (rightmost) return rightmost;
    }
    const realIp = req.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp;
  }
  return "127.0.0.1";
}
