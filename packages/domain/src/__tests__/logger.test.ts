import { describe, expect, it } from "vitest";
import { formatLogEntry } from "../index.js";

describe("structured logger", () => {
  it("outputs valid JSON with standard fields and redacts sensitive keys and URLs", () => {
    const raw = formatLogEntry("worker", "info", {
      event: "run.completed",
      runId: "run_123",
      falResponseId: "resp_456",
      userId: "user_789",
      conversationId: "conv_1",
      durationMs: 420,
      status: "completed",
      prompt: "secret user prompt",
      url: "https://fal.media/files/private.png",
      sourceUrl: "https://example.com/input.jpg",
      FAL_KEY: "key_id:key_secret",
      token: "tok_abc",
      secret: "sec_xyz",
      password: "pw",
      authorization: "Bearer my-jwt-token",
      cookie: "session=abc",
      error: new Error("Failed fetching https://secret.example.com/a.png with Key abc:def"),
    });

    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(parsed.service).toBe("worker");
    expect(parsed.level).toBe("info");
    expect(parsed.event).toBe("run.completed");
    expect(parsed.runId).toBe("run_123");
    expect(parsed.falResponseId).toBe("resp_456");
    expect(parsed.userId).toBe("user_789");
    expect(parsed.conversationId).toBe("conv_1");
    expect(parsed.durationMs).toBe(420);
    expect(parsed.status).toBe("completed");

    expect(parsed.prompt).toBe("[REDACTED]");
    expect(parsed.url).toBe("[REDACTED]");
    expect(parsed.sourceUrl).toBe("[REDACTED]");
    expect(parsed.FAL_KEY).toBe("[REDACTED]");
    expect(parsed.token).toBe("[REDACTED]");
    expect(parsed.secret).toBe("[REDACTED]");
    expect(parsed.password).toBe("[REDACTED]");
    expect(parsed.authorization).toBe("[REDACTED]");
    expect(parsed.cookie).toBe("[REDACTED]");

    const errObj = parsed.error as { message: string };
    expect(errObj.message).not.toContain("https://secret.example.com");
    expect(errObj.message).not.toContain("abc:def");
    expect(errObj.message).toContain("[REDACTED_URL]");
    expect(errObj.message).toContain("Key [REDACTED]");
  });
});
