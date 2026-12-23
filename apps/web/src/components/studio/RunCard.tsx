"use client";

import * as React from "react";
import {
  AlertTriangle,
  Clock,
  Download,
  Pencil,
  RotateCcw,
  Square,
} from "lucide-react";
import {
  isActiveRunState,
  type AgentAnswer,
  type AgentArtifact,
} from "@repo/domain";
import { Badge, Button, Card, CardContent } from "@repo/ui";
import { useDemoMode } from "../DemoModeBanner";
import { SafeMarkdown } from "../SafeMarkdown";
import { InputRequestCard } from "./InputRequestCard";
import {
  formatElapsed,
  formatNanoUsd,
  resolveArtifactUrl,
  resolveSnapshotArtifactUrl,
  type ArtifactRecord,
  type InputRequestRecord,
  type RunRecord,
  type SelectedArtifactItem,
} from "./types";

export interface RunCardProps {
  run: RunRecord;
  artifacts: ArtifactRecord[];
  inputRequests: InputRequestRecord[];
  selectedArtifactId: string | null;
  onSelectArtifact: (item: SelectedArtifactItem) => void;
  onEditArtifact: (item: SelectedArtifactItem) => void;
  onSubmitAnswer: (
    runId: string,
    inputRequestId: string,
    answer: AgentAnswer,
  ) => void;
  onCancelRun: (runId: string) => void;
  onRetryRun: (runId: string) => void;
  isAnswering?: boolean;
  isCancelling?: boolean;
  isRetrying?: boolean;
}

function useElapsedSeconds(startedAtIso: string, active: boolean): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  const started = new Date(startedAtIso).getTime();
  return Math.max(0, Math.floor((now - started) / 1000));
}

function getStepLabel(run: RunRecord): string {
  const snapshot = run.snapshot;
  if (run.state === "created") return "Queued…";
  if (run.state === "submitted") return "Submitting to studio…";
  if (run.state === "cancelling")
    return "Cancelling… charges already incurred remain.";
  if (run.state === "waiting_for_input") return "Waiting for your input…";

  const activeActivity = snapshot?.activities?.find(
    (a) => a.status === "running",
  );
  if (activeActivity) return activeActivity.label;

  const activeOp = snapshot?.output.find(
    (item) =>
      item.type === "fal.operation" &&
      (item.status === "in_progress" || item.status === "queued"),
  );
  if (activeOp && activeOp.type === "fal.operation") {
    return activeOp.progress?.message ?? activeOp.name;
  }
  return "Generating…";
}

export function RunCard({
  run,
  artifacts,
  inputRequests,
  selectedArtifactId,
  onSelectArtifact,
  onEditArtifact,
  onSubmitAnswer,
  onCancelRun,
  onRetryRun,
  isAnswering,
  isCancelling,
  isRetrying,
}: RunCardProps) {
  const isDemoMode = useDemoMode();
  const isActive = isActiveRunState(run.state);
  const elapsed = useElapsedSeconds(run.createdAt, isActive);
  const snapshot = run.snapshot;

  const runPersistedArtifacts = React.useMemo(
    () => artifacts.filter((a) => a.runId === run.id),
    [artifacts, run.id],
  );

  const displayArtifacts = React.useMemo<SelectedArtifactItem[]>(() => {
    if (runPersistedArtifacts.length > 0) {
      return runPersistedArtifacts.map((a, idx) => ({
        id: a.id,
        parentArtifactId: a.parentArtifactId,
        mediaType: a.mediaType,
        mimeType: a.mimeType,
        url: resolveArtifactUrl(a),
        label: `Result ${idx + 1}`,
        createdAt: a.createdAt,
        versionNumber: idx + 1,
      }));
    }
    const snapList: AgentArtifact[] =
      snapshot?.finalArtifacts && snapshot.finalArtifacts.length > 0
        ? snapshot.finalArtifacts
        : (snapshot?.artifacts ?? []);
    const items: SelectedArtifactItem[] = [];
    for (let idx = 0; idx < snapList.length; idx += 1) {
      const a = snapList[idx];
      if (!a) continue;
      const url = resolveSnapshotArtifactUrl(a, artifacts);
      if (!url) continue;
      items.push({
        id: a.id,
        parentArtifactId: run.requestBody.parentArtifactId ?? null,
        mediaType: a.media_type ?? "image",
        mimeType: a.files?.[0]?.mime_type ?? null,
        url,
        label: `Result ${idx + 1}`,
        createdAt: run.updatedAt,
        versionNumber: a.revision ?? 1,
      });
    }
    return items;
  }, [runPersistedArtifacts, snapshot, artifacts, run.requestBody.parentArtifactId, run.updatedAt]);

  const pendingInputs = React.useMemo(() => {
    if (snapshot?.pendingInputs && snapshot.pendingInputs.length > 0) {
      return snapshot.pendingInputs
        .filter((p) => p.status === "pending")
        .map((p) => {
          const dbMatch = inputRequests.find(
            (r) => r.falInputRequestId === p.id || r.id === p.id,
          );
          return {
            inputRequestId: dbMatch?.id ?? p.id,
            request: p,
          };
        });
    }
    return inputRequests
      .filter((r) => r.runId === run.id && r.status === "pending")
      .map((r) => ({
        inputRequestId: r.id,
        request: r.payload,
      }));
  }, [snapshot?.pendingInputs, inputRequests, run.id]);

  return (
    <div className="space-y-3" aria-label={`Run ${run.state}`}>
      {/* User Prompt Bubble */}
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-[var(--studio-radius-lg)] border border-[var(--studio-border-strong)] bg-[var(--studio-bg-elevated)] px-4 py-2.5 text-sm text-[var(--studio-text-primary)]">
          <p className="whitespace-pre-wrap">{run.requestBody.prompt}</p>
          {(run.requestBody.parentArtifactId ||
            (run.requestBody.attachmentUrls &&
              run.requestBody.attachmentUrls.length > 0)) && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {run.requestBody.parentArtifactId && (
                <Badge tone="accent">Editing previous result</Badge>
              )}
              {run.requestBody.attachmentUrls?.map((url, idx) => (
                <Badge key={url} tone="neutral">
                  Attachment {idx + 1}
                </Badge>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Assistant / Run Status Card */}
      <div className="space-y-3">
        {/* Active / Queued / Running / Waiting / Cancelling Bar */}
        {isActive && (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--studio-radius-lg)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)] px-4 py-3"
            aria-live="polite"
          >
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-full bg-[var(--studio-accent-hover)] animate-pulse"
              />
              <span className="text-sm font-medium text-[var(--studio-text-primary)]">
                {getStepLabel(run)}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1 font-mono text-xs text-[var(--studio-text-secondary)]">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                {formatElapsed(elapsed)}
              </span>
              {run.state !== "cancelling" && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  loading={isCancelling}
                  onClick={() => onCancelRun(run.id)}
                  aria-label="Cancel active run"
                >
                  <Square className="h-3 w-3" aria-hidden="true" />
                  Cancel
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Waiting for Input (Clarification / Approval) */}
        {run.state === "waiting_for_input" &&
          pendingInputs.map(({ inputRequestId, request }) => (
            <InputRequestCard
              key={inputRequestId}
              inputRequestId={inputRequestId}
              request={request}
              isSubmitting={isAnswering}
              onSubmit={(reqId, answer) => onSubmitAnswer(run.id, reqId, answer)}
            />
          ))}

        {/* Assistant Markdown Output */}
        {snapshot?.outputText && (
          <div className="rounded-[var(--studio-radius-lg)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)] px-4 py-3">
            <SafeMarkdown content={snapshot.outputText} />
          </div>
        )}

        {/* Partial Success Warning */}
        {run.state === "incomplete" && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-[var(--studio-radius-md)] border border-[var(--studio-warning)]/40 bg-[var(--studio-warning-bg)] px-3.5 py-2.5 text-xs text-[#fcd34d]"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold">Partial result</p>
              <p className="mt-0.5 opacity-90">
                {snapshot?.error?.message ??
                  run.errorMessage ??
                  "Some steps did not finish, but completed media is shown below."}
              </p>
            </div>
          </div>
        )}

        {/* Media Artifacts Grid */}
        {displayArtifacts.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {displayArtifacts.map((item) => {
              const isSelected = item.id === selectedArtifactId;
              const isVideo =
                item.mediaType === "video" ||
                item.mimeType?.startsWith("video/");
              return (
                <Card
                  key={item.id}
                  className={`overflow-hidden transition-colors ${
                    isSelected
                      ? "border-[var(--studio-accent)] ring-1 ring-[var(--studio-accent)]"
                      : ""
                  }`}
                >
                  <div className="relative bg-black/40">
                    {isVideo ? (
                      <video
                        src={item.url}
                        controls
                        preload="metadata"
                        aria-label={`Generated video: ${run.requestBody.prompt}`}
                        className="aspect-video w-full object-contain"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectArtifact(item)}
                        aria-label={`Inspect ${item.label} in canvas`}
                        className="block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)]"
                      >
                        <img
                          src={item.url}
                          alt={`Generated image for: ${run.requestBody.prompt}`}
                          loading="lazy"
                          className="aspect-square w-full object-cover"
                        />
                      </button>
                    )}
                  </div>
                  {isDemoMode && (
                    <div className="border-t border-[#fde68a] bg-[#fffbeb] px-3 py-1.5 text-[11px] font-medium text-[#92400e]">
                      Demo mode: results are simulated
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 border-t border-[var(--studio-border-subtle)] px-3 py-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => onEditArtifact(item)}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit this result
                    </Button>
                    <a
                      href={item.url}
                      download
                      aria-label={`Download ${item.label}`}
                      className="inline-flex h-8 items-center gap-1 rounded-[var(--studio-radius-sm)] px-2.5 text-xs font-medium text-[var(--studio-text-secondary)] hover:bg-[var(--studio-bg-muted)] hover:text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Download
                    </a>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        {/* Failed State */}
        {run.state === "failed" && (
          <Card className="border-[var(--studio-danger)]/40 bg-[var(--studio-danger-bg)]/40">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#b91c1c]">
                  Generation failed
                </p>
                <p className="text-xs text-[var(--studio-text-secondary)]">
                  {snapshot?.error?.message ??
                    run.errorMessage ??
                    "An unexpected error occurred during generation."}
                </p>
                {run.settledNanoUsd > 0 && (
                  <p className="text-[11px] text-[var(--studio-text-muted)]">
                    Charged: {formatNanoUsd(run.settledNanoUsd)}
                  </p>
                )}
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={isRetrying}
                onClick={() => onRetryRun(run.id)}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Cancelled State */}
        {run.state === "cancelled" && (
          <div className="flex items-center justify-between rounded-[var(--studio-radius-md)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)] px-3.5 py-2 text-xs text-[var(--studio-text-muted)]">
            <span>Run cancelled.</span>
            {run.settledNanoUsd > 0 && (
              <span>Charged: {formatNanoUsd(run.settledNanoUsd)}</span>
            )}
          </div>
        )}

        {/* Settled Cost Footer on Completed Runs */}
        {run.state === "completed" && run.settledNanoUsd > 0 && (
          <p className="text-[11px] text-[var(--studio-text-muted)]">
            Run cost: {formatNanoUsd(run.settledNanoUsd)}
          </p>
        )}
      </div>
    </div>
  );
}
