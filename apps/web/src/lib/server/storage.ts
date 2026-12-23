import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export interface PutObjectOptions {
  contentType?: string;
}

export interface StoredObject {
  body: Buffer;
  contentType: string;
}

export interface ObjectStorage {
  putObject(key: string, body: Buffer, options?: PutObjectOptions): Promise<string>;
  getObject(key: string): Promise<StoredObject | null>;
  getSignedOrProxyUrl(
    key: string,
    options?: { proxyPath?: string; expiresInSeconds?: number },
  ): string;
}

function sanitizeKey(rawKey: string): string {
  const normalized = rawKey.replace(/\\/g, "/").replace(/^\/+/, "");
  if (
    !normalized ||
    normalized.includes("\0") ||
    normalized.split("/").some((seg) => seg === "" || seg === "." || seg === "..")
  ) {
    throw new Error(`Invalid storage key: '${rawKey}'`);
  }
  return normalized;
}

function inferContentType(key: string): string {
  const ext = path.extname(key).toLowerCase();
  switch (ext) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".mp4":
      return "video/mp4";
    case ".pdf":
      return "application/pdf";
    case ".svg":
      return "image/svg+xml";
    default:
      return "application/octet-stream";
  }
}

export class LocalObjectStorage implements ObjectStorage {
  private readonly baseDir: string;

  constructor(baseDir?: string) {
    this.baseDir = path.resolve(
      baseDir ?? process.env.LOCAL_STORAGE_DIR ?? "./.data/storage",
    );
  }

  private resolvePath(key: string): string {
    const clean = sanitizeKey(key);
    const fullPath = path.resolve(this.baseDir, clean);
    if (!fullPath.startsWith(this.baseDir + path.sep) && fullPath !== this.baseDir) {
      throw new Error(`Storage key escapes base directory: '${key}'`);
    }
    return fullPath;
  }

  async putObject(
    key: string,
    body: Buffer,
    options?: PutObjectOptions,
  ): Promise<string> {
    const clean = sanitizeKey(key);
    const targetPath = this.resolvePath(clean);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, body);
    if (options?.contentType) {
      await fs.writeFile(
        `${targetPath}.meta.json`,
        JSON.stringify({ contentType: options.contentType }),
        "utf8",
      );
    }
    return clean;
  }

  async getObject(key: string): Promise<StoredObject | null> {
    const clean = sanitizeKey(key);
    const targetPath = this.resolvePath(clean);
    try {
      const body = await fs.readFile(targetPath);
      let contentType = inferContentType(clean);
      try {
        const metaRaw = await fs.readFile(`${targetPath}.meta.json`, "utf8");
        const meta = JSON.parse(metaRaw) as { contentType?: string };
        if (meta.contentType) {
          contentType = meta.contentType;
        }
      } catch {
        // Metadata sidecar is optional
      }
      return { body, contentType };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return null;
      }
      throw err;
    }
  }

  getSignedOrProxyUrl(
    key: string,
    options?: { proxyPath?: string; expiresInSeconds?: number },
  ): string {
    const clean = sanitizeKey(key);
    if (options?.proxyPath) {
      return options.proxyPath;
    }
    return `/api/uploads/${encodeURIComponent(clean)}`;
  }
}

export interface R2StorageConfig {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl?: string;
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * Lightweight S3/R2-compatible client using AWS Signature V4 over fetch.
 * Avoids adding external AWS SDK dependencies while supporting Cloudflare R2.
 */
export class S3CompatibleObjectStorage implements ObjectStorage {
  private readonly endpointUrl: URL;
  private readonly bucket: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;
  private readonly publicBaseUrl?: string;

  constructor(config: R2StorageConfig) {
    this.endpointUrl = new URL(config.endpoint);
    this.bucket = config.bucket;
    this.accessKeyId = config.accessKeyId;
    this.secretAccessKey = config.secretAccessKey;
    this.publicBaseUrl = config.publicBaseUrl;
  }

  private signHeaders(
    method: string,
    canonicalUri: string,
    payloadHash: string,
    extraHeaders: Record<string, string> = {},
  ): Record<string, string> {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const region = "auto";
    const service = "s3";

    const headers: Record<string, string> = {
      host: this.endpointUrl.host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      ...extraHeaders,
    };

    const sortedKeys = Object.keys(headers)
      .map((k) => k.toLowerCase())
      .sort();
    const canonicalHeaders = sortedKeys
      .map((k) => `${k}:${headers[k] ?? ""}\n`)
      .join("");
    const signedHeaders = sortedKeys.join(";");

    const canonicalRequest = [
      method,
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

    return headers;
  }

  private objectUrl(cleanKey: string): { url: string; canonicalUri: string } {
    const encodedKey = cleanKey.split("/").map(encodeRfc3986).join("/");
    const basePath = this.endpointUrl.pathname.replace(/\/$/, "");
    const canonicalUri = `${basePath}/${encodeRfc3986(this.bucket)}/${encodedKey}`;
    const url = `${this.endpointUrl.origin}${canonicalUri}`;
    return { url, canonicalUri };
  }

  async putObject(
    key: string,
    body: Buffer,
    options?: PutObjectOptions,
  ): Promise<string> {
    const clean = sanitizeKey(key);
    const { url, canonicalUri } = this.objectUrl(clean);
    const payloadHash = sha256Hex(body);
    const contentType = options?.contentType ?? inferContentType(clean);
    const headers = this.signHeaders("PUT", canonicalUri, payloadHash, {
      "content-type": contentType,
    });

    const res = await fetch(url, {
      method: "PUT",
      headers,
      body: new Uint8Array(body),
    });
    if (!res.ok) {
      throw new Error(`R2 putObject failed with status ${res.status}`);
    }
    return clean;
  }

  async getObject(key: string): Promise<StoredObject | null> {
    const clean = sanitizeKey(key);
    const { url, canonicalUri } = this.objectUrl(clean);
    const payloadHash = sha256Hex("");
    const headers = this.signHeaders("GET", canonicalUri, payloadHash);

    const res = await fetch(url, { method: "GET", headers });
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`R2 getObject failed with status ${res.status}`);
    }
    const arrayBuf = await res.arrayBuffer();
    return {
      body: Buffer.from(arrayBuf),
      contentType:
        res.headers.get("content-type") ?? inferContentType(clean),
    };
  }

  getSignedOrProxyUrl(
    key: string,
    options?: { proxyPath?: string; expiresInSeconds?: number },
  ): string {
    const clean = sanitizeKey(key);
    if (options?.proxyPath) {
      return options.proxyPath;
    }
    if (this.publicBaseUrl) {
      return `${this.publicBaseUrl.replace(/\/$/, "")}/${clean}`;
    }
    return `/api/uploads/${encodeURIComponent(clean)}`;
  }
}

export function createStorageFromEnv(): ObjectStorage {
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
    return new S3CompatibleObjectStorage({
      endpoint,
      bucket,
      accessKeyId,
      secretAccessKey,
      publicBaseUrl: process.env.R2_PUBLIC_BASE_URL || undefined,
    });
  }

  return new LocalObjectStorage();
}
