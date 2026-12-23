import { describe, expect, it } from "vitest";
import { isBlockedIp, validateExternalUrl } from "../ssrf";

describe("ssrf protection", () => {
  it("blocks non-https schemes", async () => {
    await expect(
      validateExternalUrl("http://example.com/image.png", { skipDnsLookup: true }),
    ).rejects.toThrow("Only https:// URLs are allowed");

    await expect(
      validateExternalUrl("file:///etc/passwd", { skipDnsLookup: true }),
    ).rejects.toThrow("Only https:// URLs are allowed");

    await expect(
      validateExternalUrl("javascript:alert(1)", { skipDnsLookup: true }),
    ).rejects.toThrow("Only https:// URLs are allowed");
  });

  it("blocks localhost, .local, .internal, and metadata hostnames", async () => {
    for (const url of [
      "https://localhost/test",
      "https://sub.localhost/test",
      "https://service.local/test",
      "https://metadata.google.internal/computeMetadata/v1/",
    ]) {
      await expect(
        validateExternalUrl(url, { skipDnsLookup: true }),
      ).rejects.toThrow();
    }
  });

  it("blocks private, loopback, link-local, and CGNAT IPv4/IPv6 addresses", () => {
    expect(isBlockedIp("127.0.0.1")).toBe(true);
    expect(isBlockedIp("10.0.0.5")).toBe(true);
    expect(isBlockedIp("172.16.0.1")).toBe(true);
    expect(isBlockedIp("192.168.1.10")).toBe(true);
    expect(isBlockedIp("169.254.169.254")).toBe(true);
    expect(isBlockedIp("100.64.0.1")).toBe(true);
    expect(isBlockedIp("::1")).toBe(true);
    expect(isBlockedIp("fe80::1")).toBe(true);
    expect(isBlockedIp("::ffff:127.0.0.1")).toBe(true);

    expect(isBlockedIp("8.8.8.8")).toBe(false);
    expect(isBlockedIp("1.1.1.1")).toBe(false);
  });

  it("allows valid public https URLs", async () => {
    const parsed = await validateExternalUrl("https://cdn.example.com/a.png", {
      skipDnsLookup: true,
    });
    expect(parsed.hostname).toBe("cdn.example.com");
  });
});
