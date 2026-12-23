"use client";

import * as React from "react";
import { Film, Image as ImageIcon, Layers, Sparkles } from "lucide-react";
import { Badge, Card, CardContent } from "@repo/ui";

export interface StarterPreset {
  id: string;
  title: string;
  description: string;
  outputPreview: string;
  prompt: string;
  tag: string;
  icon: "image" | "video" | "layers" | "sparkles";
}

export const STARTER_PRESETS: StarterPreset[] = [
  {
    id: "product-shot",
    title: "Studio Product Shot",
    description: "Clean e-commerce hero frame with soft rim lighting.",
    outputPreview: "4:5 editorial product render",
    prompt:
      "Create a minimalist studio product photograph of a matte black ceramic pour-over kettle on warm travertine stone, soft morning window light.",
    tag: "Image",
    icon: "image",
  },
  {
    id: "character-portrait",
    title: "Consistent Character",
    description: "Establish a character look you can refine across scenes.",
    outputPreview: "Portrait + style anchor",
    prompt:
      "Create a warm cinematic portrait of an indie bookstore owner in a sunlit wooden shop, wearing round glasses and a sage linen apron.",
    tag: "Portrait",
    icon: "sparkles",
  },
  {
    id: "animate-poster",
    title: "Animate a Poster",
    description: "Clarify pacing & approve video generation before spend.",
    outputPreview: "5s looping motion clip",
    prompt:
      "Create an animated poster video of neon rain reflecting on wet Tokyo cobblestones at night with gentle camera push-in.",
    tag: "Video",
    icon: "video",
  },
  {
    id: "layered-edit",
    title: "Layered Scene Direction",
    description: "Start with a base scene, then iterate layer by layer.",
    outputPreview: "Multi-turn visual edit",
    prompt:
      "Generate a cozy architectural living room with floor-to-ceiling windows overlooking misty pine mountains at dusk.",
    tag: "Layers",
    icon: "layers",
  },
];

function PresetIcon({ icon }: { icon: StarterPreset["icon"] }) {
  switch (icon) {
    case "video":
      return <Film className="h-4 w-4 text-[var(--studio-accent-hover)]" aria-hidden="true" />;
    case "layers":
      return <Layers className="h-4 w-4 text-[var(--studio-accent-hover)]" aria-hidden="true" />;
    case "sparkles":
      return <Sparkles className="h-4 w-4 text-[var(--studio-accent-hover)]" aria-hidden="true" />;
    default:
      return <ImageIcon className="h-4 w-4 text-[var(--studio-accent-hover)]" aria-hidden="true" />;
  }
}

export interface StarterCardsProps {
  onSelectPreset: (prompt: string) => void;
  disabled?: boolean;
}

export function StarterCards({ onSelectPreset, disabled }: StarterCardsProps) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col items-center justify-center gap-6 py-8">
      <div className="space-y-2.5 text-center">
        <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--studio-accent-hover)]">
          New thread
        </p>
        <h2
          className="text-3xl font-normal tracking-tight text-[var(--studio-text-primary)] sm:text-4xl"
          style={{ fontFamily: "var(--studio-font-serif)" }}
        >
          What would you like to create?
        </h2>
        <p className="mx-auto max-w-md text-sm text-[var(--studio-text-secondary)]">
          Describe the outcome you want. Every result becomes a layer you can
          refine, animate, or branch.
        </p>
      </div>

      <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
        {STARTER_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            disabled={disabled}
            onClick={() => onSelectPreset(preset.prompt)}
            className="group rounded-[var(--studio-radius-xl)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)] disabled:opacity-50"
          >
            <Card className="h-full rounded-[var(--studio-radius-xl)] border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)]/80 transition-all duration-150 group-hover:border-[var(--studio-accent-hover)]/60 group-hover:bg-[var(--studio-bg-elevated)]">
              <CardContent className="flex h-full flex-col justify-between gap-3.5 p-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-[var(--studio-radius-md)] bg-[var(--studio-accent-muted)]">
                      <PresetIcon icon={preset.icon} />
                    </div>
                    <Badge tone="neutral">{preset.tag}</Badge>
                  </div>
                  <h3 className="text-sm font-semibold text-[var(--studio-text-primary)]">
                    {preset.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-[var(--studio-text-secondary)]">
                    {preset.description}
                  </p>
                </div>
                <p className="text-[11px] font-medium text-[var(--studio-accent-hover)]">
                  Example: {preset.outputPreview} →
                </p>
              </CardContent>
            </Card>
          </button>
        ))}
      </div>
    </div>
  );
}
