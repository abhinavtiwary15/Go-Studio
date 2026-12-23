import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { ArtifactStorage, ArtifactStoragePutInput } from "./types.js";

function sanitizeKey(rawKey: string): string {
  const normalized = rawKey.replace(/\\/g, "/").replace(/^\/+/, "");
  if (
    !normalized ||
    normalized.includes("\0") ||
    normalized
      .split("/")
      .some((seg) => seg === "" || seg === "." || seg === "..")
  ) {
    throw new Error(`Invalid storage key: '${rawKey}'`);
  }
  return normalized;
}

export class InMemoryArtifactStorage implements ArtifactStorage {
  readonly objects = new Map<
    string,
    { body: Uint8Array; contentType: string }
  >();

  async putObject(input: ArtifactStoragePutInput): Promise<{ key: string }> {
    const clean = sanitizeKey(input.key);
    this.objects.set(clean, {
      body: input.body,
      contentType: input.contentType,
    });
    return { key: clean };
  }
}

export class LocalDiskArtifactStorage implements ArtifactStorage {
  private readonly rootDir: string;

  constructor(rootDir = "./.data/artifacts") {
    this.rootDir = path.resolve(rootDir);
  }

  async putObject(input: ArtifactStoragePutInput): Promise<{ key: string }> {
    const safeKey = sanitizeKey(input.key);
    const targetPath = path.resolve(this.rootDir, safeKey);
    if (
      !targetPath.startsWith(this.rootDir + path.sep) &&
      targetPath !== this.rootDir
    ) {
      throw new Error(`Invalid storage key path traversal: '${input.key}'`);
    }
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, input.body);
    return { key: safeKey };
  }
}

export interface R2ArtifactStorageConfig {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function sha256Hex(data: Uint8Array | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * S3/R2-compatible ArtifactStorage using AWS Signature V4 over fetch.
 */
export class S3CompatibleArtifactStorage implements ArtifactStorage {
  private readonly endpointUrl: URL;
  private readonly bucket: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;

  constructor(config: R2ArtifactStorageConfig) {
    this.endpointUrl = new URL(config.endpoint);
    this.bucket = config.bucket;
    this.accessKeyId = config.accessKeyId;
    this.secretAccessKey = config.secretAccessKey;
  }

  async putObject(input: ArtifactStoragePutInput): Promise<{ key: string }> {
    const clean = sanitizeKey(input.key);
    const encodedKey = clean.split("/").map(encodeRfc3986).join("/");
    const basePath = this.endpointUrl.pathname.replace(/\/$/, "");
    const canonicalUri = `${basePath}/${encodeRfc3986(this.bucket)}/${encodedKey}`;
    const url = `${this.endpointUrl.origin}${canonicalUri}`;

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const region = "auto";
    const service = "s3";
    const payloadHash = sha256Hex(input.body);

    const headers: Record<string, string> = {
      host: this.endpointUrl.host,
      "content-type": input.contentType,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    };

    const sortedKeys = Object.keys(headers).sort();
    const canonicalHeaders = sortedKeys
      .map((k) => `${k}:${headers[k] ?? ""}\n`)
      .join("");
    const signedHeaders = sortedKeys.join(";");

    const canonicalRequest = [
      "PUT",
      canonicalUri,
      "",
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");

    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join("\n");

    const kDate = hmacSha256(`AWS4${this.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, region);
    const kService = hmacSha256(kRegion, service);
    const kSigning = hmacSha256(kService, "aws4_request");
    const signature = crypto
      .createHmac("sha256", kSigning)
      .update(stringToSign, "utf8")
      .digest("hex");

    headers.authorization =
      `AWS4-HMAC-SHA256 Credential=${this.accessKeyId}/${credentialScope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const res = await fetch(url, {
      method: "PUT",
      headers,
      body: Uint8Array.from(input.body),
    });
    if (!res.ok) {
      throw new Error(`R2 putObject failed with status ${res.status}`);
    }
    return { key: clean };
  }
}

export function createWorkerStorageFromEnv(): ArtifactStorage {
  const endpoint =
    process.env.R2_ENDPOINT ||
    (process.env.R2_ACCOUNT_ID
      ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
      : "");
  const bucket = process.env.R2_BUCKET || process.env.R2_BUCKET_NAME || "";
  const accessKeyId = process.env.R2_ACCESS_KEY_ID || "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || "";

  const anyR2Set = Boolean(
    endpoint || bucket || accessKeyId || secretAccessKey,
  );
  if (anyR2Set && !(endpoint && bucket && accessKeyId && secretAccessKey)) {
    throw new Error(
      "Incomplete R2 configuration: set R2_ENDPOINT (or R2_ACCOUNT_ID), R2_BUCKET (or R2_BUCKET_NAME), R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY together.",
    );
  }

  if (endpoint && bucket && accessKeyId && secretAccessKey) {
    return new S3CompatibleArtifactStorage({
      endpoint,
      bucket,
      accessKeyId,
      secretAccessKey,
    });
  }

  return new LocalDiskArtifactStorage(
    process.env.ARTIFACT_STORAGE_DIR ??
      process.env.LOCAL_STORAGE_DIR ??
      "./.data/artifacts",
  );
}

const DATA_URL_RE = /^data:([^;,]+)(?:;base64)?,(.*)$/i;

export async function fetchArtifactBytes(
  url: string,
  fallbackMimeType: string,
): Promise<{ body: Uint8Array; contentType: string }> {
  const dataMatch = DATA_URL_RE.exec(url);
  if (dataMatch) {
    const mimeType = dataMatch[1] || fallbackMimeType;
    const payload = dataMatch[2] ?? "";
    const isBase64 = url
      .slice(0, url.indexOf(","))
      .toLowerCase()
      .includes(";base64");
    const body = isBase64
      ? Uint8Array.from(Buffer.from(payload, "base64"))
      : Uint8Array.from(Buffer.from(decodeURIComponent(payload), "utf8"));
    return { body, contentType: mimeType };
  }

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(
      `Failed to fetch artifact from '${url}': HTTP ${res.status}`,
    );
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  const contentType = res.headers.get("content-type") ?? fallbackMimeType;
  return { body: buf, contentType };
}
