import { describe, expect, it } from "vitest";
import { ContextBuilder } from "../context-builder.js";

describe("ContextBuilder", () => {
  const builder = new ContextBuilder();

  it("builds input_text with prompt, direction controls, and @entities", () => {
    const built = builder.build({
      prompt: "Create a portrait of @luna_cat in a neon alley",
      directionControls: {
        aspectRatio: "16:9",
        resolution: "1080p",
        duration: 5,
        generateAudio: true,
        style: "Cyberpunk",
        camera: "35mm anamorphic",
        lighting: "Rim neon",
        skill: "product-shot",
        reviewBeforeGenerating: true,
      },
      entities: [
        {
          id: "ent_1",
          handle: "luna_cat",
          name: "Luna",
          type: "character",
          description: "Calico cat wearing a red scarf",
          falLibraryId: "lib_123",
        },
      ],
    });

    expect(built.referencedEntityHandles).toEqual(["luna_cat"]);
    expect(built.skills).toEqual(["product-shot"]);
    expect(built.generationSettingsOverrides).toEqual({
      preferences: {
        aspect_ratio: "16:9",
        resolution: "1080p",
        duration: 5,
        generate_audio: true,
      },
      reviewBeforeGenerating: true,
    });

    const textPart = built.content[0];
    expect(textPart?.type).toBe("input_text");
    if (textPart?.type === "input_text") {
      expect(textPart.text).toContain("Create a portrait of @luna_cat");
      expect(textPart.text).toContain("Style: Cyberpunk");
      expect(textPart.text).toContain("Camera: 35mm anamorphic");
      expect(textPart.text).toContain("Lighting: Rim neon");
      expect(textPart.text).toContain(
        "@luna_cat (character: Luna: Calico cat wearing a red scarf) [library:lib_123]",
      );
    }
  });

  it("maps image attachments, non-image files, and parent artifact", () => {
    const built = builder.build({
      prompt: "Edit the background to sunset",
      attachments: [
        { url: "https://cdn.example.com/ref.png", mimeType: "image/png" },
        { url: "https://cdn.example.com/brief.pdf", mimeType: "application/pdf" },
      ],
      attachmentUrls: ["https://cdn.example.com/extra.webp"],
      parentArtifact: {
        id: "art_local_1",
        falArtifactId: "fal_art_99",
      },
    });

    expect(built.content).toEqual([
      { type: "input_text", text: "Edit the background to sunset" },
      { type: "input_image", image_url: "https://cdn.example.com/ref.png" },
      {
        type: "input_file",
        file_url: "https://cdn.example.com/brief.pdf",
        mime_type: "application/pdf",
      },
      { type: "input_image", image_url: "https://cdn.example.com/extra.webp" },
      { type: "fal.input_artifact", artifact_id: "fal_art_99", revision: 1 },
    ]);
  });

  it("enforces still-image policy and reviewBeforeGenerating when allowVideo is false", () => {
    const built = builder.build({
      prompt: "A studio product shot",
      allowVideo: false,
      directionControls: { aspectRatio: "1:1" },
    });

    expect(built.allowVideo).toBe(false);
    expect(built.generationSettingsOverrides?.reviewBeforeGenerating).toBe(true);
    const textPart = built.content[0];
    expect(textPart?.type).toBe("input_text");
    if (textPart?.type === "input_text") {
      expect(textPart.text).toContain("Still image output only");
    }
  });
});
