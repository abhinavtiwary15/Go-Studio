import dns from "node:dns/promises";
import net from "node:net";
import { DomainError } from "@repo/domain";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "ip6-localhost",
  "ip6-loopback",
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split(".").map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return -1;
  }
  return (
    (((parts[0] ?? 0) << 24) |
      ((parts[1] ?? 0) << 16) |
      ((parts[2] ?? 0) << 8) |
      (parts[3] ?? 0)) >>>
    0
  );
}

function inCidr4(ipInt: number, base: string, prefixLen: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (baseInt < 0 || ipInt < 0) return true;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

export function isBlockedIpv4(ip: string): boolean {
  const ipInt = ipv4ToInt(ip);
  if (ipInt < 0) return true;
  return (
    inCidr4(ipInt, "0.0.0.0", 8) || // "This" network
    inCidr4(ipInt, "10.0.0.0", 8) || // RFC1918
    inCidr4(ipInt, "100.64.0.0", 10) || // CGNAT
    inCidr4(ipInt, "127.0.0.0", 8) || // Loopback
    inCidr4(ipInt, "169.254.0.0", 16) || // Link-local / Cloud metadata
    inCidr4(ipInt, "172.16.0.0", 12) || // RFC1918
    inCidr4(ipInt, "192.0.0.0", 24) || // IETF protocol assignments
    inCidr4(ipInt, "192.0.2.0", 24) || // TEST-NET-1
    inCidr4(ipInt, "192.168.0.0", 16) || // RFC1918
    inCidr4(ipInt, "198.18.0.0", 15) || // Benchmarking
    inCidr4(ipInt, "198.51.100.0", 24) || // TEST-NET-2
    inCidr4(ipInt, "203.0.113.0", 24) || // TEST-NET-3
    inCidr4(ipInt, "224.0.0.0", 4) || // Multicast
    inCidr4(ipInt, "240.0.0.0", 4) // Reserved / Broadcast
  );
}

export function isBlockedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase().split("%")[0] ?? "";
  if (normalized === "::" || normalized === "::1") {
    return true;
  }

  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1)
  if (normalized.startsWith("::ffff:")) {
    const v4Part = normalized.slice("::ffff:".length);
    if (net.isIPv4(v4Part)) {
      return isBlockedIpv4(v4Part);
    }
    return true;
  }

  // Unique local addresses (fc00::/7)
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) {
    return true;
  }

  // Link-local (fe80::/10)
  if (
    normalized.startsWith("fe8") ||
    normalized.startsWith("fe9") ||
    normalized.startsWith("fea") ||
    normalized.startsWith("feb")
  ) {
    return true;
  }

  // Multicast (ff00::/8)
  if (normalized.startsWith("ff")) {
    return true;
  }

  return false;
}

export function isBlockedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isBlockedIpv4(ip);
  if (family === 6) return isBlockedIpv6(ip);
  return true;
}

export interface ValidateUrlOptions {
  skipDnsLookup?: boolean;
}

/**
 * Validates an external URL against SSRF risks:
 * - HTTPS only
 * - No embedded credentials
 * - Blocks localhost, .local, .internal, metadata hostnames
 * - Resolves DNS and blocks all private, loopback, link-local, and reserved IPs
 */
export async function validateExternalUrl(
  rawUrl: string,
  options?: ValidateUrlOptions,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new DomainError("VALIDATION_ERROR", `Invalid URL: '${rawUrl}'`);
  }

  if (parsed.protocol !== "https:") {
    throw new DomainError(
      "VALIDATION_ERROR",
      "Only https:// URLs are allowed for external attachments.",
    );
  }

  if (parsed.username || parsed.password) {
    throw new DomainError(
      "VALIDATION_ERROR",
      "URLs with embedded credentials are not allowed.",
    );
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new DomainError(
      "VALIDATION_ERROR",
      "URL hostname is not permitted.",
    );
  }

  if (net.isIP(hostname) !== 0) {
    if (isBlockedIp(hostname)) {
      throw new DomainError(
        "VALIDATION_ERROR",
        "Private or reserved IP addresses are not permitted.",
      );
    }
    return parsed;
  }

  if (!options?.skipDnsLookup) {
    let records: Array<{ address: string; family: number }>;
    try {
      records = await dns.lookup(hostname, { all: true });
    } catch {
      throw new DomainError(
        "VALIDATION_ERROR",
        `Could not resolve hostname '${hostname}'.`,
      );
    }

    if (records.length === 0) {
      throw new DomainError(
        "VALIDATION_ERROR",
        `Hostname '${hostname}' resolved to no addresses.`,
      );
    }

    for (const record of records) {
      if (isBlockedIp(record.address)) {
        throw new DomainError(
          "VALIDATION_ERROR",
          "URL resolves to a private or reserved IP address.",
        );
      }
    }
  }

  return parsed;
}
