import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { LocalObjectStorage } from "../storage";

describe("LocalObjectStorage", () => {
  const tmpDir = path.join(os.tmpdir(), `go-studio-storage-${Date.now()}`);

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("stores and retrieves objects and blocks path traversal", async () => {
    const storage = new LocalObjectStorage(tmpDir);
    const key = "uploads/user-1/sample.png";
    const data = Buffer.from("hello-png");

    await storage.putObject(key, data, { contentType: "image/png" });
    const loaded = await storage.getObject(key);
    expect(loaded).not.toBeNull();
    expect(loaded?.body.toString("utf8")).toBe("hello-png");
    expect(loaded?.contentType).toBe("image/png");

    await expect(storage.getObject("../escape.txt")).rejects.toThrow(
      "Invalid storage key",
    );
  });
});
