import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { sniffMimeType, validateAndSanitizeUpload } from "../uploads";

describe("upload validation and EXIF stripping", () => {
  it("rejects SVG/HTML/arbitrary text disguised with fake headers", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(sniffMimeType(svg)).toBeNull();
    await expect(validateAndSanitizeUpload(svg)).rejects.toThrow(
      "Unsupported or unrecognized file format",
    );
  });

  it("sniffs PNG, JPEG, WebP, and MP4 magic bytes", () => {
    expect(
      sniffMimeType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])),
    ).toBe("image/png");
    expect(
      sniffMimeType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])),
    ).toBe("image/jpeg");
    expect(
      sniffMimeType(Buffer.from("RIFF\x00\x00\x00\x00WEBP", "latin1")),
    ).toBe("image/webp");
    expect(
      sniffMimeType(Buffer.from("\x00\x00\x00\x18ftypmp42", "latin1")),
    ).toBe("video/mp4");
  });

  it("re-encodes JPEG and strips EXIF metadata", async () => {
    const withExif = await sharp({
      create: {
        width: 16,
        height: 16,
        channels: 3,
        background: { r: 255, g: 0, b: 0 },
      },
    })
      .jpeg()
      .withMetadata({
        exif: {
          IFD0: {
            Copyright: "SecretLocation",
            Make: "TestCamera",
          },
        },
      })
      .toBuffer();

    const metaBefore = await sharp(withExif).metadata();
    expect(metaBefore.exif).toBeDefined();

    const sanitized = await validateAndSanitizeUpload(withExif);
    expect(sanitized.mimeType).toBe("image/jpeg");
    expect(sanitized.width).toBe(16);
    expect(sanitized.height).toBe(16);

    const metaAfter = await sharp(sanitized.buffer).metadata();
    expect(metaAfter.exif).toBeUndefined();
  });
});
