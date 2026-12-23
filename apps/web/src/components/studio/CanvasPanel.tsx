"use client";

import * as React from "react";
import { Columns2, Download, GitBranch, Layers, Pencil } from "lucide-react";
import { Badge, Button, Card, CardContent } from "@repo/ui";
import type { SelectedArtifactItem } from "./types";

export interface CanvasPanelProps {
  selectedArtifact: SelectedArtifactItem | null;
  allArtifacts: SelectedArtifactItem[];
  onSelectArtifact: (item: SelectedArtifactItem) => void;
  onEditArtifact: (item: SelectedArtifactItem) => void;
}

interface TreeNode {
  item: SelectedArtifactItem;
  depth: number;
}

function buildVersionTree(artifacts: SelectedArtifactItem[]): TreeNode[] {
  const byId = new Map(artifacts.map((a) => [a.id, a]));
  const childrenMap = new Map<string, SelectedArtifactItem[]>();
  const roots: SelectedArtifactItem[] = [];

  for (const item of artifacts) {
    if (item.parentArtifactId && byId.has(item.parentArtifactId)) {
      const list = childrenMap.get(item.parentArtifactId) ?? [];
      list.push(item);
      childrenMap.set(item.parentArtifactId, list);
    } else {
      roots.push(item);
    }
  }

  const flattened: TreeNode[] = [];
  const visit = (node: SelectedArtifactItem, depth: number) => {
    flattened.push({ item: node, depth });
    const children = childrenMap.get(node.id) ?? [];
    for (const child of children) {
      visit(child, depth + 1);
    }
  };

  for (const root of roots) {
    visit(root, 0);
  }
  return flattened;
}

function ArtifactMedia({
  item,
  labelPrefix,
}: {
  item: SelectedArtifactItem;
  labelPrefix: string;
}) {
  const isVideo =
    item.mediaType === "video" || item.mimeType?.startsWith("video/");
  if (isVideo) {
    return (
      <video
        src={item.url}
        controls
        preload="metadata"
        aria-label={`${labelPrefix}: ${item.label}`}
        className="aspect-video w-full object-contain"
      />
    );
  }
  return (
    <img
      src={item.url}
      alt={`${labelPrefix}: ${item.label}`}
      className="max-h-[320px] w-full object-contain"
    />
  );
}

export function CanvasPanel({
  selectedArtifact,
  allArtifacts,
  onSelectArtifact,
  onEditArtifact,
}: CanvasPanelProps) {
  const [compareMode, setCompareMode] = React.useState(false);
  const [manualCompareId, setManualCompareId] = React.useState<string | null>(
    null,
  );

  const treeNodes = React.useMemo(
    () => buildVersionTree(allArtifacts),
    [allArtifacts],
  );

  if (!selectedArtifact) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] text-[var(--studio-text-muted)]">
          <Layers className="h-5 w-5" aria-hidden="true" />
        </div>
        <h2 className="text-sm font-semibold text-[var(--studio-text-primary)]">
          Canvas Preview
        </h2>
        <p className="mt-1 text-xs text-[var(--studio-text-muted)]">
          Generated images and videos appear here with version lineage and quick
          edit actions.
        </p>
      </div>
    );
  }

  const parent = selectedArtifact.parentArtifactId
    ? (allArtifacts.find((a) => a.id === selectedArtifact.parentArtifactId) ??
      null)
    : null;

  const fallbackCompareTarget =
    parent ??
    allArtifacts.find((a) => a.id !== selectedArtifact.id) ??
    null;

  const compareTarget =
    (manualCompareId
      ? allArtifacts.find((a) => a.id === manualCompareId)
      : null) ?? fallbackCompareTarget;

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--studio-text-muted)]">
          Canvas
        </h2>
        <div className="flex items-center gap-1.5">
          {allArtifacts.length > 1 && (
            <Button
              type="button"
              variant={compareMode ? "primary" : "secondary"}
              size="sm"
              aria-pressed={compareMode}
              onClick={() => setCompareMode((prev) => !prev)}
            >
              <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
              Compare
            </Button>
          )}
          <Badge tone="accent">v{selectedArtifact.versionNumber}</Badge>
        </div>
      </div>

      {compareMode && compareTarget ? (
        <Card className="overflow-hidden">
          <CardContent className="space-y-3 p-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--studio-text-primary)]">
                Side-by-side comparison
              </span>
              <label className="flex items-center gap-1.5 text-[var(--studio-text-secondary)]">
                <span className="sr-only">Compare against version</span>
                <select
                  aria-label="Compare against version"
                  value={compareTarget.id}
                  onChange={(e) => setManualCompareId(e.target.value)}
                  className="rounded border border-[var(--studio-border-strong)] bg-[var(--studio-bg-surface)] px-2 py-0.5 text-xs text-[var(--studio-text-primary)]"
                >
                  {allArtifacts
                    .filter((a) => a.id !== selectedArtifact.id)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label} (v{a.versionNumber})
                      </option>
                    ))}
                </select>
              </label>
            </div>
            <div
              className="grid grid-cols-2 gap-2"
              aria-label="Artifact comparison view"
            >
              <div className="space-y-1">
                <p className="text-[11px] font-medium text-[var(--studio-text-secondary)]">
                  {compareTarget.label} (v{compareTarget.versionNumber})
                </p>
                <div className="overflow-hidden rounded border border-[var(--studio-border-subtle)] bg-black/50">
                  <ArtifactMedia item={compareTarget} labelPrefix="Compare" />
                </div>
              </div>
              <div className="space-y-1">
                <p className="text-[11px] font-medium text-[var(--studio-accent-hover)]">
                  {selectedArtifact.label} (v{selectedArtifact.versionNumber})
                </p>
                <div className="overflow-hidden rounded border border-[var(--studio-accent)] bg-black/50">
                  <ArtifactMedia
                    item={selectedArtifact}
                    labelPrefix="Selected"
                  />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="bg-black/50">
            <ArtifactMedia
              item={selectedArtifact}
              labelPrefix="Canvas preview"
            />
          </div>
          <CardContent className="space-y-3 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[var(--studio-text-primary)]">
                {selectedArtifact.label}
              </span>
              <span className="text-xs text-[var(--studio-text-muted)]">
                {selectedArtifact.mediaType ?? "media"}
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-xs text-[var(--studio-text-secondary)]">
              <GitBranch
                className="h-3.5 w-3.5 text-[var(--studio-text-muted)]"
                aria-hidden="true"
              />
              {parent ? (
                <span>
                  Branched from {parent.label} (v{parent.versionNumber})
                </span>
              ) : selectedArtifact.parentArtifactId ? (
                <span>Edited from parent artifact</span>
              ) : (
                <span>Original layer</span>
              )}
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="flex-1"
                onClick={() => onEditArtifact(selectedArtifact)}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                Edit this result
              </Button>
              <a
                href={selectedArtifact.url}
                download
                aria-label={`Download ${selectedArtifact.label}`}
                className="inline-flex h-8 items-center gap-1 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-strong)] bg-[var(--studio-bg-elevated)] px-3 text-xs font-medium text-[var(--studio-text-primary)] hover:bg-[var(--studio-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download
              </a>
            </div>
          </CardContent>
        </Card>
      )}

      {treeNodes.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--studio-text-muted)]">
            Version tree ({treeNodes.length})
          </h3>
          <div className="space-y-1" role="tree" aria-label="Artifact version tree">
            {treeNodes.map(({ item, depth }) => {
              const active = item.id === selectedArtifact.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="treeitem"
                  aria-selected={active}
                  onClick={() => onSelectArtifact(item)}
                  style={{ paddingLeft: `${10 + depth * 14}px` }}
                  className={`flex w-full items-center justify-between rounded-[var(--studio-radius-md)] border py-2 pr-2.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)] ${
                    active
                      ? "border-[var(--studio-accent)] bg-[var(--studio-accent-muted)] text-[var(--studio-text-primary)]"
                      : "border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)] text-[var(--studio-text-secondary)] hover:bg-[var(--studio-bg-elevated)]"
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate font-medium">
                    {depth > 0 && (
                      <span
                        aria-hidden="true"
                        className="text-[var(--studio-text-muted)]"
                      >
                        ↳
                      </span>
                    )}
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="text-[11px] text-[var(--studio-text-muted)]">
                    v{item.versionNumber}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
