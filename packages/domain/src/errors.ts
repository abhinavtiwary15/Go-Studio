import { z } from "zod";

export const DomainErrorCodeSchema = z.enum([
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "ACTIVE_RUN_EXISTS",
  "BUDGET_EXCEEDED",
  "RATE_LIMITED",
  "INVALID_STATE_TRANSITION",
  "PAYLOAD_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE",
  "UPSTREAM_ERROR",
  "INTERNAL_ERROR",
  "GUEST_TRIAL_EXHAUSTED",
  "GUEST_VIDEO_BLOCKED",
  "GUEST_EDIT_REQUIRES_SIGNUP",
  "GUEST_DAILY_CAP_REACHED",
]);

export type DomainErrorCode = z.infer<typeof DomainErrorCodeSchema>;

export const ERROR_HTTP_STATUS: Record<DomainErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  ACTIVE_RUN_EXISTS: 409,
  BUDGET_EXCEEDED: 402,
  RATE_LIMITED: 429,
  INVALID_STATE_TRANSITION: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  UPSTREAM_ERROR: 502,
  INTERNAL_ERROR: 500,
  GUEST_TRIAL_EXHAUSTED: 403,
  GUEST_VIDEO_BLOCKED: 403,
  GUEST_EDIT_REQUIRES_SIGNUP: 403,
  GUEST_DAILY_CAP_REACHED: 429,
};

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly statusCode: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: DomainErrorCode,
    message: string,
    options?: {
      statusCode?: number;
      details?: Record<string, unknown>;
      cause?: unknown;
    },
  ) {
    super(message, { cause: options?.cause });
    this.name = "DomainError";
    this.code = code;
    this.statusCode = options?.statusCode ?? ERROR_HTTP_STATUS[code];
    this.details = options?.details;
  }
}

export const ApiErrorResponseSchema = z.object({
  error: z.object({
    code: DomainErrorCodeSchema,
    message: z.string(),
    details: z.record(z.unknown()).optional(),
  }),
});

export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

export function toApiErrorResponse(err: unknown): {
  statusCode: number;
  body: ApiErrorResponse;
} {
  if (err instanceof DomainError) {
    return {
      statusCode: err.statusCode,
      body: {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      },
    };
  }
  return {
    statusCode: 500,
    body: {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      },
    },
  };
}
