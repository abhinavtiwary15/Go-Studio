export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogFields {
  event: string;
  runId?: string | null;
  falResponseId?: string | null;
  userId?: string | null;
  conversationId?: string | null;
  durationMs?: number;
  status?: string | number;
  code?: string;
  message?: string;
  error?: unknown;
  [key: string]: unknown;
}

export interface Logger {
  debug(fields: LogFields): void;
  info(fields: LogFields): void;
  warn(fields: LogFields): void;
  error(fields: LogFields): void;
}

const SENSITIVE_KEYS = new Set([
  "prompt",
  "url",
  "sourceurl",
  "source_url",
  "imageurl",
  "image_url",
  "fileurl",
  "file_url",
  "key",
  "apikey",
  "api_key",
  "fal_key",
  "falkey",
  "token",
  "accesstoken",
  "access_token",
  "refreshtoken",
  "refresh_token",
  "idtoken",
  "id_token",
  "secret",
  "password",
  "authorization",
  "cookie",
  "cookies",
  "set-cookie",
]);

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (SENSITIVE_KEYS.has(lower)) return true;
  if (
    lower.endsWith("secret") ||
    lower.endsWith("token") ||
    lower.endsWith("password") ||
    lower.endsWith("apikey") ||
    lower.endsWith("api_key") ||
    lower.endsWith("prompt")
  ) {
    return true;
  }
  return false;
}

function redactString(value: string): string {
  return value
    .replace(/https?:\/\/[^\s"'`<>]+/gi, "[REDACTED_URL]")
    .replace(/Key\s+[A-Za-z0-9_-]+:[A-Za-z0-9_-]+/gi, "Key [REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]");
}

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= 4) return "[TRUNCATED]";

  if (value instanceof Error) {
    const out: Record<string, unknown> = {
      name: value.name,
      message: redactString(value.message),
    };
    const code = (value as { code?: unknown }).code;
    if (typeof code === "string" || typeof code === "number") {
      out.code = code;
    }
    return out;
  }

  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeValue(item, depth + 1));
  }

  if (typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(k)) {
        result[k] = "[REDACTED]";
      } else {
        result[k] = sanitizeValue(v, depth + 1);
      }
    }
    return result;
  }

  return String(value);
}

export function formatLogEntry(
  service: string,
  level: LogLevel,
  fields: LogFields,
): string {
  const {
    event,
    runId,
    falResponseId,
    userId,
    conversationId,
    durationMs,
    status,
    ...rest
  } = fields;

  const sanitizedRest = sanitizeValue(rest) as Record<string, unknown>;

  const entry: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    level,
    service,
    event,
    ...(runId !== undefined ? { runId } : {}),
    ...(falResponseId !== undefined ? { falResponseId } : {}),
    ...(userId !== undefined ? { userId } : {}),
    ...(conversationId !== undefined ? { conversationId } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(status !== undefined ? { status } : {}),
    ...sanitizedRest,
  };

  return JSON.stringify(entry);
}

export function createLogger(service: string): Logger {
  const emit = (level: LogLevel, fields: LogFields): void => {
    const line = formatLogEntry(service, level, fields);
    if (level === "error") {
      console.error(line);
    } else if (level === "warn") {
      console.warn(line);
    } else {
      console.log(line);
    }
  };

  return {
    debug: (fields) => emit("debug", fields),
    info: (fields) => emit("info", fields),
    warn: (fields) => emit("warn", fields),
    error: (fields) => emit("error", fields),
  };
}
