"use client";

import * as React from "react";
import {
  Link2,
  Paperclip,
  Send,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { DirectionControls } from "@repo/domain";
import { Badge, Button, Input } from "@repo/ui";
import { uploadFile } from "./api";
import type { SelectedArtifactItem } from "./types";

export interface ComposerProps {
  prompt: string;
  onPromptChange: (value: string) => void;
  editingArtifact: SelectedArtifactItem | null;
  onClearEditingArtifact: () => void;
  attachments: string[];
  onAddAttachment: (url: string) => void;
  onRemoveAttachment: (url: string) => void;
  directionControls: DirectionControls;
  onDirectionControlsChange: (next: DirectionControls) => void;
  onSubmit: () => void;
  disabled?: boolean;
  isSubmitting?: boolean;
  hasActiveRun?: boolean;
  isOverBudget?: boolean;
  isGuestExhausted?: boolean;
}

const ASPECT_RATIOS = ["1:1", "16:9", "9:16", "4:3"] as const;
const STYLES = [
  "photorealistic",
  "cinematic",
  "editorial",
  "illustration",
] as const;
const CAMERAS = ["close-up", "wide", "overhead", "tracking"] as const;
const LIGHTINGS = ["studio", "golden-hour", "neon", "dramatic"] as const;

export function Composer({
  prompt,
  onPromptChange,
  editingArtifact,
  onClearEditingArtifact,
  attachments,
  onAddAttachment,
  onRemoveAttachment,
  directionControls,
  onDirectionControlsChange,
  onSubmit,
  disabled,
  isSubmitting,
  hasActiveRun,
  isOverBudget,
  isGuestExhausted,
}: ComposerProps) {
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [showUrlInput, setShowUrlInput] = React.useState(false);
  const [showControls, setShowControls] = React.useState(true);
  const [urlDraft, setUrlDraft] = React.useState("");
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [isUploading, setIsUploading] = React.useState(false);

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setUploadError(null);
    setIsUploading(true);
    try {
      const result = await uploadFile(file);
      onAddAttachment(result.url);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : "Failed to upload file.",
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleAddUrl = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = urlDraft.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith("https://")) {
      setUploadError("Pasted media URLs must use https://");
      return;
    }
    setUploadError(null);
    onAddAttachment(trimmed);
    setUrlDraft("");
    setShowUrlInput(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!canSend) return;
      onSubmit();
    }
  };

  const isBlocked = Boolean(isOverBudget || isGuestExhausted);
  const activeDirectionCount = [
    directionControls.aspectRatio,
    directionControls.style,
    directionControls.camera,
    directionControls.lighting,
  ].filter(Boolean).length;

  const canSend =
    Boolean(prompt.trim()) &&
    !disabled &&
    !isSubmitting &&
    !hasActiveRun &&
    !isBlocked &&
    !isUploading;

  return (
    <div className="border-t border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)] p-3 sm:p-4">
      <div className="mx-auto max-w-3xl space-y-2.5">
        {/* Selected artifact & attachment pills */}
        {(editingArtifact || attachments.length > 0) && (
          <div className="flex flex-wrap items-center gap-2">
            {editingArtifact && (
              <Badge tone="accent" className="gap-1.5 py-1 pl-2.5 pr-1.5">
                <span>Editing: {editingArtifact.label}</span>
                <button
                  type="button"
                  onClick={onClearEditingArtifact}
                  aria-label="Clear selected artifact to edit"
                  className="rounded-full p-0.5 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </Badge>
            )}
            {attachments.map((url, idx) => (
              <Badge
                key={url}
                tone="neutral"
                className="gap-1.5 py-1 pl-2.5 pr-1.5"
              >
                <span className="max-w-[180px] truncate">
                  Ref {idx + 1}: {url}
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(url)}
                  aria-label={`Remove attachment ${idx + 1}`}
                  className="rounded-full p-0.5 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </Badge>
            ))}
          </div>
        )}

        {/* URL attach popover */}
        {showUrlInput && (
          <form onSubmit={handleAddUrl} className="flex items-end gap-2">
            <div className="flex-1">
              <Input
                label="Attach HTTPS image or video URL"
                placeholder="https://example.com/reference.png"
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
              />
            </div>
            <Button type="submit" variant="secondary" size="md">
              Attach
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={() => setShowUrlInput(false)}
            >
              Cancel
            </Button>
          </form>
        )}

        {/* Direction controls */}
        {showControls && (
          <div
            role="group"
            aria-label="Creative direction controls"
            className="flex flex-wrap items-center gap-2.5 rounded-[var(--studio-radius-md)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] p-2.5 text-xs"
          >
            <label className="flex items-center gap-1.5 text-[var(--studio-text-secondary)]">
              <span>Aspect Ratio</span>
              <select
                aria-label="Aspect ratio"
                value={directionControls.aspectRatio ?? ""}
                onChange={(e) =>
                  onDirectionControlsChange({
                    ...directionControls,
                    aspectRatio: (e.target.value ||
                      undefined) as DirectionControls["aspectRatio"],
                  })
                }
                className="rounded border border-[var(--studio-border-strong)] bg-[var(--studio-bg-surface)] px-2 py-1 text-xs text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)]"
              >
                <option value="">Auto</option>
                {ASPECT_RATIOS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-[var(--studio-text-secondary)]">
              <span>Style</span>
              <select
                aria-label="Style"
                value={directionControls.style ?? ""}
                onChange={(e) =>
                  onDirectionControlsChange({
                    ...directionControls,
                    style: e.target.value || undefined,
                  })
                }
                className="rounded border border-[var(--studio-border-strong)] bg-[var(--studio-bg-surface)] px-2 py-1 text-xs text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)]"
              >
                <option value="">None</option>
                {STYLES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-[var(--studio-text-secondary)]">
              <span>Camera</span>
              <select
                aria-label="Camera"
                value={directionControls.camera ?? ""}
                onChange={(e) =>
                  onDirectionControlsChange({
                    ...directionControls,
                    camera: e.target.value || undefined,
                  })
                }
                className="rounded border border-[var(--studio-border-strong)] bg-[var(--studio-bg-surface)] px-2 py-1 text-xs text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)]"
              >
                <option value="">None</option>
                {CAMERAS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-[var(--studio-text-secondary)]">
              <span>Lighting</span>
              <select
                aria-label="Lighting"
                value={directionControls.lighting ?? ""}
                onChange={(e) =>
                  onDirectionControlsChange({
                    ...directionControls,
                    lighting: e.target.value || undefined,
                  })
                }
                className="rounded border border-[var(--studio-border-strong)] bg-[var(--studio-bg-surface)] px-2 py-1 text-xs text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)]"
              >
                <option value="">None</option>
                {LIGHTINGS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {uploadError && (
          <p role="alert" className="text-xs text-[#b91c1c]">
            {uploadError}
          </p>
        )}

        {/* Main prompt box */}
        <div className="rounded-[var(--studio-radius-xl)] border border-[var(--studio-border-strong)] bg-[var(--studio-bg-surface)] p-2.5 shadow-[0_10px_30px_-14px_rgba(23,23,26,0.12)] transition-colors focus-within:border-[var(--studio-accent)]">
          <label htmlFor="studio-prompt-input" className="sr-only">
            Creative prompt
          </label>
          <textarea
            id="studio-prompt-input"
            rows={2}
            value={prompt}
            onChange={(e) => onPromptChange(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isBlocked}
            placeholder={
              isGuestExhausted
                ? "Free trial complete: sign up free to keep creating, editing & animating"
                : isOverBudget
                  ? "Studio budget reached: increase budget to continue"
                  : editingArtifact
                    ? `Describe how to edit ${editingArtifact.label}…`
                    : "Describe what you want to create…"
            }
            className="w-full resize-none bg-transparent px-2 py-1.5 text-sm leading-relaxed text-[var(--studio-text-primary)] placeholder:text-[var(--studio-text-muted)] focus:outline-none disabled:opacity-60"
          />

          <div className="flex items-center justify-between gap-2 pt-1.5">
            <div className="flex items-center gap-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,video/mp4"
                onChange={handleFileChange}
                className="sr-only"
                aria-label="Upload reference image or video"
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                loading={isUploading}
                onClick={() => fileInputRef.current?.click()}
                aria-label="Upload reference file"
              >
                <Paperclip className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Upload</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowUrlInput((prev) => !prev)}
                aria-label="Attach media URL"
              >
                <Link2 className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">URL</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={showControls}
                onClick={() => setShowControls((prev) => !prev)}
                aria-label="Toggle creative direction controls"
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Direction</span>
                {activeDirectionCount > 0 && (
                  <span className="ml-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--studio-accent)] px-1 text-[10px] font-semibold text-white">
                    {activeDirectionCount}
                  </span>
                )}
              </Button>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="hidden text-[11px] text-[var(--studio-text-muted)] md:inline">
                Enter to send · Shift+Enter newline
              </span>
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={isSubmitting}
                disabled={!canSend}
                onClick={onSubmit}
                aria-label="Send prompt"
                className="rounded-full px-4"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Send
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
