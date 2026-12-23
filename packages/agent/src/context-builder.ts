import type {
  AgentGenerationSettingsOverrides,
  AgentInputPart,
  BuiltAgentContext,
  ContextBuildAttachment,
  ContextBuildInput,
} from "./types.js";

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|svg)(?:[?#].*)?$/i;

function isImageAttachment(attachment: ContextBuildAttachment): boolean {
  if (attachment.mimeType?.startsWith("image/")) {
    return true;
  }
  return IMAGE_EXT_RE.test(attachment.url);
}

/**
 * Builds typed Agent input parts and generation overrides from prompt,
 * creative direction controls, @referenced world entities, uploaded media,
 * and an optional parent artifact for iterative edits.
 */
export class ContextBuilder {
  build(input: ContextBuildInput): BuiltAgentContext {
    const content: AgentInputPart[] = [];
    const textSections: string[] = [input.prompt.trim()];

    const controls = input.directionControls;
    if (controls) {
      const creativeNotes: string[] = [];
      if (controls.style) creativeNotes.push(`Style: ${controls.style}`);
      if (controls.camera) creativeNotes.push(`Camera: ${controls.camera}`);
      if (controls.lighting) {
        creativeNotes.push(`Lighting: ${controls.lighting}`);
      }
      if (creativeNotes.length > 0) {
        textSections.push(`Direction controls:\n${creativeNotes.join("\n")}`);
      }
    }

    const referencedEntityHandles: string[] = [];
    if (input.entities && input.entities.length > 0) {
      const entityLines = input.entities.map((entity) => {
        referencedEntityHandles.push(entity.handle);
        const desc = entity.description ? `: ${entity.description}` : "";
        const libRef = entity.falLibraryId
          ? ` [library:${entity.falLibraryId}]`
          : "";
        return `@${entity.handle} (${entity.type}: ${entity.name}${desc})${libRef}`;
      });
      textSections.push(`World entities:\n${entityLines.join("\n")}`);
    }

    if (input.allowVideo === false) {
      textSections.push(
        "Policy constraint: Still image output only.",
      );
    }

    content.push({
      type: "input_text",
      text: textSections.join("\n\n"),
    });

    const attachments: ContextBuildAttachment[] = [
      ...(input.attachments ?? []),
      ...(input.attachmentUrls ?? []).map((url) => ({ url })),
    ];

    for (const attachment of attachments) {
      if (isImageAttachment(attachment)) {
        content.push({
          type: "input_image",
          image_url: attachment.url,
        });
      } else {
        content.push({
          type: "input_file",
          file_url: attachment.url,
          ...(attachment.mimeType ? { mime_type: attachment.mimeType } : {}),
        });
      }
    }

    if (input.parentArtifact) {
      content.push({
        type: "fal.input_artifact",
        artifact_id: input.parentArtifact.falArtifactId,
        revision: 1,
      });
    }

    const allowVideo = input.allowVideo ?? true;
    const effectiveControls =
      !allowVideo && controls?.reviewBeforeGenerating === undefined
        ? { ...controls, reviewBeforeGenerating: true }
        : controls;
    const generationSettingsOverrides = buildOverrides(effectiveControls);
    const skills = controls?.skill ? [controls.skill] : undefined;

    return {
      content,
      ...(generationSettingsOverrides ? { generationSettingsOverrides } : {}),
      ...(skills ? { skills } : {}),
      referencedEntityHandles,
      allowVideo,
    };
  }
}

function buildOverrides(
  controls: ContextBuildInput["directionControls"],
): AgentGenerationSettingsOverrides | undefined {
  if (!controls) return undefined;

  const preferences: NonNullable<AgentGenerationSettingsOverrides["preferences"]> =
    {};
  if (controls.aspectRatio !== undefined) {
    preferences.aspect_ratio = controls.aspectRatio;
  }
  if (controls.resolution !== undefined) {
    preferences.resolution = controls.resolution;
  }
  if (controls.duration !== undefined) {
    preferences.duration = controls.duration;
  }
  if (controls.generateAudio !== undefined) {
    preferences.generate_audio = controls.generateAudio;
  }

  const hasPrefs = Object.keys(preferences).length > 0;
  const hasReview = controls.reviewBeforeGenerating !== undefined;

  if (!hasPrefs && !hasReview) {
    return undefined;
  }

  return {
    ...(hasPrefs ? { preferences } : {}),
    ...(hasReview
      ? { reviewBeforeGenerating: controls.reviewBeforeGenerating }
      : {}),
  };
}
