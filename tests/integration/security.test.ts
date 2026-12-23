import crypto from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import type SharpFactory from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeAgentGateway } from "@repo/agent";
import {
  artifacts,
  conversations,
  createDb,
  ensureSchema,
  InMemoryRunEventBus,
  inputRequests,
  runs,
  users,
  worldEntities,
  type DbHandle,
} from "@repo/db";
import { DomainError } from "@repo/domain";
import { LocalObjectStorage } from "../../apps/web/src/lib/server/storage.ts";
import { validateExternalUrl } from "../../apps/web/src/lib/server/ssrf.ts";
import {
  MAX_IMAGE_UPLOAD_BYTES,
  validateAndSanitizeUpload,
} from "../../apps/web/src/lib/server/uploads.ts";

const webRequire = createRequire(
  path.resolve(import.meta.dirname, "../../apps/web/package.json"),
);
const sharp = webRequire("sharp") as typeof SharpFactory;

let currentDbHandle: DbHandle;
let currentEventBus: InMemoryRunEventBus;
let currentStorage: LocalObjectStorage;
let currentGateway: FakeAgentGateway;
let activeSessionUser: { id: string; email: string; name: string } | null = null;

vi.mock("@/lib/server/auth", () => ({
  requireSessionUser: vi.fn(async () => {
    if (!activeSessionUser) {
      throw new DomainError("UNAUTHORIZED", "Authentication required.");
    }
    return activeSessionUser;
  }),
  assertSameOriginIfPresent: vi.fn(() => undefined),
}));

vi.mock("@/lib/server/db", () => ({
  ensureDbReady: vi.fn(async () => currentDbHandle.db),
  getDbHandle: vi.fn(() => currentDbHandle),
  getEventBus: vi.fn(() => currentEventBus),
  getStorage: vi.fn(() => currentStorage),
  getAgentGateway: vi.fn(() => currentGateway),
  triggerEmbeddedRun: vi.fn(() => undefined),
  triggerEmbeddedAnswer: vi.fn(() => undefined),
  triggerEmbeddedCancel: vi.fn(() => undefined),
}));

import { GET as getConversationRoute } from "../../apps/web/src/app/api/conversations/[id]/route.ts";
import { POST as createRunRoute } from "../../apps/web/src/app/api/conversations/[id]/runs/route.ts";
import { GET as getRunEventsRoute } from "../../apps/web/src/app/api/runs/[id]/events/route.ts";
import { POST as submitAnswerRoute } from "../../apps/web/src/app/api/runs/[id]/answers/route.ts";
import { POST as cancelRunRoute } from "../../apps/web/src/app/api/runs/[id]/cancel/route.ts";
import { POST as retryRunRoute } from "../../apps/web/src/app/api/runs/[id]/retry/route.ts";
import { GET as getArtifactRoute } from "../../apps/web/src/app/api/artifacts/[id]/route.ts";
import { GET as getUploadRoute } from "../../apps/web/src/app/api/uploads/[...key]/route.ts";
import {
  GET as listEntitiesRoute,
  POST as createEntityRoute,
} from "../../apps/web/src/app/api/entities/route.ts";

describe("Security Integration Suite", () => {
  const userA = {
    id: "user_sec_a",
    email: "alice@example.com",
    name: "Alice",
  };
  const userB = {
    id: "user_sec_b",
    email: "bob@example.com",
    name: "Bob",
  };

  let convAId: string;
  let runAId: string;
  let failedRunAId: string;
  let inputReqAId: string;
  let artifactAId: string;
  let ssrfArtifactAId: string;
  let entityAId: string;
  let uploadKeyA: string;

  beforeEach(async () => {
    currentDbHandle = createDb("memory://");
    await ensureSchema(currentDbHandle);
    currentEventBus = new InMemoryRunEventBus();
    currentStorage = new LocalObjectStorage("./.data/test-security-storage");
    currentGateway = new FakeAgentGateway();
    activeSessionUser = userA;

    const now = new Date();
    await currentDbHandle.db.insert(users).values([
      {
        id: userA.id,
        email: userA.email,
        name: userA.name,
        emailVerified: true,
        budgetLimitNanoUsd: 5_000_000_000,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: userB.id,
        email: userB.email,
        name: userB.name,
        emailVerified: true,
        budgetLimitNanoUsd: 5_000_000_000,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    convAId = crypto.randomUUID();
    await currentDbHandle.db.insert(conversations).values({
      id: convAId,
      userId: userA.id,
      title: "Alice Private Studio",
      createdAt: now,
      updatedAt: now,
    });

    runAId = crypto.randomUUID();
    await currentDbHandle.db.insert(runs).values({
      id: runAId,
      conversationId: convAId,
      userId: userA.id,
      idempotencyKey: crypto.randomUUID(),
      sequenceNumber: 1,
      requestBody: { prompt: "Private prompt", idempotencyKey: "k1" },
      state: "waiting_for_input",
      reservedNanoUsd: 500_000_000,
      settledNanoUsd: 0,
      createdAt: now,
      updatedAt: now,
    });

    failedRunAId = crypto.randomUUID();
    await currentDbHandle.db.insert(runs).values({
      id: failedRunAId,
      conversationId: convAId,
      userId: userA.id,
      idempotencyKey: crypto.randomUUID(),
      sequenceNumber: 1,
      requestBody: { prompt: "Failed private prompt", idempotencyKey: "k2" },
      state: "failed",
      reservedNanoUsd: 0,
      settledNanoUsd: 0,
      createdAt: now,
      updatedAt: now,
    });

    inputReqAId = crypto.randomUUID();
    await currentDbHandle.db.insert(inputRequests).values({
      id: inputReqAId,
      runId: runAId,
      conversationId: convAId,
      userId: userA.id,
      falInputRequestId: `fal_req_${inputReqAId}`,
      kind: "approval",
      prompt: "Approve private video?",
      payload: {
        id: `fal_req_${inputReqAId}`,
        kind: "approval",
        prompt: "Approve private video?",
      },
      status: "pending",
      createdAt: now,
    });

    artifactAId = crypto.randomUUID();
    await currentDbHandle.db.insert(artifacts).values({
      id: artifactAId,
      runId: runAId,
      conversationId: convAId,
      userId: userA.id,
      falArtifactId: `fal_art_${artifactAId}`,
      kind: "media",
      mediaType: "image",
      mimeType: "image/png",
      sourceUrl: "data:image/png;base64,iVBORw0KGgo=",
      createdAt: now,
    });

    ssrfArtifactAId = crypto.randomUUID();
    await currentDbHandle.db.insert(artifacts).values({
      id: ssrfArtifactAId,
      runId: runAId,
      conversationId: convAId,
      userId: userA.id,
      falArtifactId: `fal_art_${ssrfArtifactAId}`,
      kind: "media",
      mediaType: "image",
      mimeType: "image/png",
      sourceUrl: "https://93.184.216.34/redirect-me.png",
      createdAt: now,
    });

    entityAId = crypto.randomUUID();
    await currentDbHandle.db.insert(worldEntities).values({
      id: entityAId,
      userId: userA.id,
      type: "character",
      name: "Alice Mascot",
      handle: "alice_mascot",
      createdAt: now,
      updatedAt: now,
    });

    uploadKeyA = `uploads/${userA.id}/${crypto.randomUUID()}.png`;
    await currentStorage.putObject(uploadKeyA, Buffer.from("png-bytes"), {
      contentType: "image/png",
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await currentEventBus.close();
    await currentDbHandle.close();
  });

  describe("1. Cross-user isolation", () => {
    it("blocks User B from reading or mutating User A's conversations, runs, SSE, answers, cancel, retry, artifacts, uploads, and entities", async () => {
      activeSessionUser = userB;

      const convRes = await getConversationRoute(
        new Request(`http://localhost/api/conversations/${convAId}`),
        { params: Promise.resolve({ id: convAId }) },
      );
      expect([403, 404]).toContain(convRes.status);

      const createRunRes = await createRunRoute(
        new Request(`http://localhost/api/conversations/${convAId}/runs`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            prompt: "Hijack",
            idempotencyKey: crypto.randomUUID(),
          }),
        }),
        { params: Promise.resolve({ id: convAId }) },
      );
      expect([403, 404]).toContain(createRunRes.status);

      const sseRes = await getRunEventsRoute(
        new Request(`http://localhost/api/runs/${runAId}/events`),
        { params: Promise.resolve({ id: runAId }) },
      );
      expect([403, 404]).toContain(sseRes.status);

      const ansRes = await submitAnswerRoute(
        new Request(`http://localhost/api/runs/${runAId}/answers`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            inputRequestId: inputReqAId,
            idempotencyKey: crypto.randomUUID(),
            answer: { kind: "approval", decision: "approve" },
          }),
        }),
        { params: Promise.resolve({ id: runAId }) },
      );
      expect([403, 404]).toContain(ansRes.status);

      const cancelRes = await cancelRunRoute(
        new Request(`http://localhost/api/runs/${runAId}/cancel`, {
          method: "POST",
        }),
        { params: Promise.resolve({ id: runAId }) },
      );
      expect([403, 404]).toContain(cancelRes.status);

      const retryRes = await retryRunRoute(
        new Request(`http://localhost/api/runs/${failedRunAId}/retry`, {
          method: "POST",
        }),
        { params: Promise.resolve({ id: failedRunAId }) },
      );
      expect([403, 404]).toContain(retryRes.status);

      const artifactRes = await getArtifactRoute(
        new Request(`http://localhost/api/artifacts/${artifactAId}`),
        { params: Promise.resolve({ id: artifactAId }) },
      );
      expect([403, 404]).toContain(artifactRes.status);

      const uploadRes = await getUploadRoute(
        new Request(`http://localhost/api/uploads/${uploadKeyA}`),
        { params: Promise.resolve({ key: uploadKeyA.split("/") }) },
      );
      expect([403, 404]).toContain(uploadRes.status);

      const listEntitiesRes = await listEntitiesRoute(
        new Request("http://localhost/api/entities"),
      );
      expect(listEntitiesRes.status).toBe(200);
      const listJson = (await listEntitiesRes.json()) as {
        entities: Array<{ id: string }>;
      };
      expect(listJson.entities.map((e) => e.id)).not.toContain(entityAId);

      const createEntityRes = await createEntityRoute(
        new Request("http://localhost/api/entities", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            type: "character",
            name: "Steal Ref",
            handle: "steal_ref",
            referenceArtifactId: artifactAId,
          }),
        }),
      );
      expect([403, 404]).toContain(createEntityRes.status);
    });
  });

  describe("2. Bad upload validation & EXIF stripping", () => {
    it("rejects spoofed magic bytes (HTML, SVG, PE/ELF executables) even if named .png", async () => {
      const payloads = [
        Buffer.from("<html><script>alert(1)</script></html>", "utf8"),
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', "utf8"),
        Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00]), // MZ EXE
        Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00]), // ELF
      ];

      for (const buf of payloads) {
        await expect(validateAndSanitizeUpload(buf)).rejects.toMatchObject({
          code: "UNSUPPORTED_MEDIA_TYPE",
        });
      }
    });

    it("rejects oversized image payloads (> 25 MiB)", async () => {
      const oversized = Buffer.alloc(MAX_IMAGE_UPLOAD_BYTES + 1, 0);
      // PNG magic header
      oversized[0] = 0x89;
      oversized[1] = 0x50;
      oversized[2] = 0x4e;
      oversized[3] = 0x47;
      oversized[4] = 0x0d;
      oversized[5] = 0x0a;
      oversized[6] = 0x1a;
      oversized[7] = 0x0a;

      await expect(validateAndSanitizeUpload(oversized)).rejects.toMatchObject({
        code: "PAYLOAD_TOO_LARGE",
      });
    });

    it("strips EXIF/GPS metadata from uploaded JPEG images via sharp", async () => {
      const jpegWithExif = await sharp({
        create: {
          width: 32,
          height: 32,
          channels: 3,
          background: { r: 20, g: 100, b: 220 },
        },
      })
        .jpeg()
        .withExif({
          IFD0: { Make: "SecretPhone", Model: "ModelX" },
          IFD3: { GPSLatitudeRef: "N" },
        })
        .toBuffer();

      const beforeMeta = await sharp(jpegWithExif).metadata();
      expect(beforeMeta.exif).toBeDefined();

      const sanitized = await validateAndSanitizeUpload(jpegWithExif);
      expect(sanitized.mimeType).toBe("image/jpeg");

      const afterMeta = await sharp(sanitized.buffer).metadata();
      expect(afterMeta.exif).toBeUndefined();
    });
  });

  describe("3. SSRF protection", () => {
    it("blocks http://, localhost, private/loopback/metadata IPs, IPv6 ::1, and embedded credentials", async () => {
      const blockedUrls = [
        "http://example.com/image.png",
        "https://localhost/admin",
        "https://127.0.0.1/secret",
        "https://169.254.169.254/latest/meta-data/",
        "https://10.0.0.1/internal",
        "https://[::1]/loopback",
        "https://user:pass@93.184.216.34/image.png",
      ];

      for (const rawUrl of blockedUrls) {
        await expect(
          validateExternalUrl(rawUrl, { skipDnsLookup: true }),
        ).rejects.toMatchObject({
          code: "VALIDATION_ERROR",
        });
      }
    });

    it("re-validates redirect hops in /api/artifacts/[id] and blocks redirect-hop SSRF", async () => {
      activeSessionUser = userA;

      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          new Response(null, {
            status: 302,
            headers: {
              location: "http://169.254.169.254/latest/meta-data/",
            },
          }),
        );

      const res = await getArtifactRoute(
        new Request(`http://localhost/api/artifacts/${ssrfArtifactAId}`),
        { params: Promise.resolve({ id: ssrfArtifactAId }) },
      );

      expect(res.status).toBe(400);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });
});
