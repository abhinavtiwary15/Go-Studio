import sharp from "sharp";
import { DomainError } from "@repo/domain";

export const MAX_IMAGE_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MiB
export const MAX_VIDEO_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MiB

export type SniffedMimeType =
  | "image/png"
  | "image/jpeg"
  | "image/webp"
  | "video/mp4";

/**
 * Inspect magic bytes to determine the true media MIME type.
 * Rejects SVG, HTML, executables, and spoofed Content-Type headers.
 */
export function sniffMimeType(buffer: Buffer): SniffedMimeType | null {
  if (buffer.length < 12) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  // MP4 / ISO BMFF: ....ftyp
  if (buffer.subarray(4, 8).toString("ascii") === "ftyp") {
    return "video/mp4";
  }

  return null;
}

export interface SanitizedUploadResult {
  buffer: Buffer;
  mimeType: SniffedMimeType;
  extension: string;
  sizeBytes: number;
  width?: number;
  height?: number;
}

/**
 * Validates magic bytes, enforces per-media size limits, and for images
 * re-encodes with sharp to neutralize polyglots and strip EXIF/GPS metadata.
 */
export async function validateAndSanitizeUpload(
  rawBuffer: Buffer,
): Promise<SanitizedUploadResult> {
  if (rawBuffer.length === 0) {
    throw new DomainError("VALIDATION_ERROR", "Uploaded file is empty.");
  }

  const mimeType = sniffMimeType(rawBuffer);
  if (!mimeType) {
    throw new DomainError(
      "UNSUPPORTED_MEDIA_TYPE",
      "Unsupported or unrecognized file format. Allowed formats: PNG, JPEG, WebP, MP4.",
    );
  }

  if (mimeType === "video/mp4") {
    if (rawBuffer.length > MAX_VIDEO_UPLOAD_BYTES) {
      throw new DomainError(
        "PAYLOAD_TOO_LARGE",
        `Video exceeds maximum size of ${MAX_VIDEO_UPLOAD_BYTES / (1024 * 1024)} MiB.`,
      );
    }
    return {
      buffer: rawBuffer,
      mimeType,
      extension: "mp4",
      sizeBytes: rawBuffer.length,
    };
  }

  if (rawBuffer.length > MAX_IMAGE_UPLOAD_BYTES) {
    throw new DomainError(
      "PAYLOAD_TOO_LARGE",
      `Image exceeds maximum size of ${MAX_IMAGE_UPLOAD_BYTES / (1024 * 1024)} MiB.`,
    );
  }

  try {
    // Auto-orient based on EXIF orientation, then re-encode without metadata
    // to strip all EXIF/IPTC/XMP/GPS tags and neutralize polyglots.
    const pipeline = sharp(rawBuffer, {
      limitInputPixels: 100_000_000, // 100 MP ceiling against decompression bombs
    }).rotate();

    let encoded: Buffer;
    let extension: string;

    if (mimeType === "image/png") {
      encoded = await pipeline.png({ compressionLevel: 9 }).toBuffer();
      extension = "png";
    } else if (mimeType === "image/jpeg") {
      encoded = await pipeline.jpeg({ quality: 92, mozjpeg: true }).toBuffer();
      extension = "jpg";
    } else {
      encoded = await pipeline.webp({ quality: 92 }).toBuffer();
      extension = "webp";
    }

    const meta = await sharp(encoded).metadata();

    return {
      buffer: encoded,
      mimeType,
      extension,
      sizeBytes: encoded.length,
      width: meta.width,
      height: meta.height,
    };
  } catch (err) {
    throw new DomainError(
      "UNSUPPORTED_MEDIA_TYPE",
      "Image could not be decoded safely.",
      { cause: err },
    );
  }
}
