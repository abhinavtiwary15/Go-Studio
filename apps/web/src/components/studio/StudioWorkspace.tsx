"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  History,
  LogOut,
  PanelRight,
  WifiOff,
} from "lucide-react";
import {
  isActiveRunState,
  isTerminalRunState,
  type AgentAnswer,
  type AgentSnapshot,
  type DirectionControls,
  type RunState,
} from "@repo/domain";
import { Badge, Button, LiveRegion, Sheet } from "@repo/ui";
import { authClient } from "../auth-client";
import {
  cancelRun,
  createConversation,
  createRun,
  fetchConversationDetail,
  fetchConversations,
  fetchSession,
  fetchUsage,
  retryRun,
  signOut,
  submitAnswer,
} from "./api";
import { CanvasPanel } from "./CanvasPanel";
import { Composer } from "./Composer";
import { HistorySidebar } from "./HistorySidebar";
import { RunCard } from "./RunCard";
import { StarterCards } from "./StarterCards";
import {
  formatNanoUsd,
  resolveArtifactUrl,
  type ConversationDetail,
  type SelectedArtifactItem,
} from "./types";

function makeIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `key-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function StudioWorkspace() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [activeConversationId, setActiveConversationId] = React.useState<
    string | null
  >(null);
  const [pendingEditArtifactId, setPendingEditArtifactId] = React.useState<
    string | null
  >(null);

  const [prompt, setPrompt] = React.useState("");
  const [guestUpgradePrompt, setGuestUpgradePrompt] = React.useState<
    string | null
  >(null);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const convParam = params.get("conversationId");
    const editParam = params.get("editArtifactId");
    const promptParam = params.get("prompt");
    if (convParam) {
      setActiveConversationId(convParam);
    }
    if (editParam) {
      setPendingEditArtifactId(editParam);
    }
    if (promptParam) {
      setPrompt(promptParam);
    }
  }, []);
  const [editingArtifact, setEditingArtifact] =
    React.useState<SelectedArtifactItem | null>(null);
  const [selectedArtifact, setSelectedArtifact] =
    React.useState<SelectedArtifactItem | null>(null);
  const [attachments, setAttachments] = React.useState<string[]>([]);
  const [directionControls, setDirectionControls] =
    React.useState<DirectionControls>({});
  const [historySheetOpen, setHistorySheetOpen] = React.useState(false);
  const [canvasSheetOpen, setCanvasSheetOpen] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [liveMessage, setLiveMessage] = React.useState("");
  const [isOnline, setIsOnline] = React.useState(true);
  const [sseReconnecting, setSseReconnecting] = React.useState(false);

  const threadEndRef = React.useRef<HTMLDivElement>(null);

  // Track browser online/offline state
  React.useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // Auth session query + seamless anonymous guest sign-in on /studio
  const anonAttemptedRef = React.useRef(false);
  const [isSigningInAnon, setIsSigningInAnon] = React.useState(false);

  const sessionQuery = useQuery({
    queryKey: ["session"],
    queryFn: fetchSession,
  });

  React.useEffect(() => {
    if (
      sessionQuery.isSuccess &&
      !sessionQuery.data &&
      !anonAttemptedRef.current
    ) {
      anonAttemptedRef.current = true;
      setIsSigningInAnon(true);
      void authClient.signIn
        .anonymous()
        .then(() => {
          void queryClient.invalidateQueries({ queryKey: ["session"] });
          void queryClient.invalidateQueries({ queryKey: ["usage"] });
          void queryClient.invalidateQueries({ queryKey: ["conversations"] });
        })
        .catch(() => {
          setActionError("Could not start guest session. Please sign in.");
        })
        .finally(() => {
          setIsSigningInAnon(false);
        });
    }
  }, [sessionQuery.isSuccess, sessionQuery.data, queryClient]);

  const isAuthenticated = Boolean(sessionQuery.data);

  // Conversations list
  const conversationsQuery = useQuery({
    queryKey: ["conversations"],
    queryFn: fetchConversations,
    enabled: isAuthenticated,
  });

  // Usage / budget
  const usageQuery = useQuery({
    queryKey: ["usage"],
    queryFn: fetchUsage,
    enabled: isAuthenticated,
  });

  // Active conversation detail
  const detailQuery = useQuery({
    queryKey: ["conversation", activeConversationId],
    queryFn: () => fetchConversationDetail(activeConversationId!),
    enabled: isAuthenticated && Boolean(activeConversationId),
  });

  const detail = detailQuery.data;
  const activeRun = React.useMemo(
    () => detail?.runs.find((r) => isActiveRunState(r.state)) ?? null,
    [detail?.runs],
  );

  // Build normalized artifact list for canvas & lineage
  const allArtifacts = React.useMemo<SelectedArtifactItem[]>(() => {
    if (!detail) return [];
    return detail.artifacts.map((a, idx) => ({
      id: a.id,
      parentArtifactId: a.parentArtifactId,
      mediaType: a.mediaType,
      mimeType: a.mimeType,
      url: resolveArtifactUrl(a),
      label: `Layer ${idx + 1}`,
      createdAt: a.createdAt,
      versionNumber: idx + 1,
    }));
  }, [detail]);

  // Auto-select latest artifact (or deep-linked editArtifactId) when conversation artifacts load
  React.useEffect(() => {
    if (allArtifacts.length === 0) {
      setSelectedArtifact(null);
      return;
    }
    if (pendingEditArtifactId) {
      const target = allArtifacts.find((a) => a.id === pendingEditArtifactId);
      if (target) {
        setSelectedArtifact(target);
        setEditingArtifact(target);
        setPendingEditArtifactId(null);
        return;
      }
    }
    setSelectedArtifact((prev) => {
      if (prev && allArtifacts.some((a) => a.id === prev.id)) {
        return prev;
      }
      return allArtifacts[allArtifacts.length - 1] ?? null;
    });
  }, [allArtifacts, pendingEditArtifactId]);

  // Scroll to bottom when runs update
  React.useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [detail?.runs.length, activeRun?.state]);

  // SSE subscription for active run
  const activeRunId = activeRun?.id ?? null;
  const activeRunConversationId = activeRun?.conversationId ?? null;

  React.useEffect(() => {
    if (!activeRunId || !activeRunConversationId) {
      setSseReconnecting(false);
      return;
    }

    const eventSource = new EventSource(
      `/api/runs/${encodeURIComponent(activeRunId)}/events`,
      { withCredentials: true },
    );

    eventSource.onopen = () => {
      setSseReconnecting(false);
    };

    eventSource.addEventListener("run.snapshot", (event) => {
      try {
        const snapshot = JSON.parse(
          (event as MessageEvent<string>).data,
        ) as AgentSnapshot;
        queryClient.setQueryData<ConversationDetail>(
          ["conversation", activeRunConversationId],
          (prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              runs: prev.runs.map((r) => {
                if (r.id !== snapshot.runId) return r;
                if (snapshot.sequenceNumber < r.sequenceNumber) return r;
                return {
                  ...r,
                  state: snapshot.state,
                  sequenceNumber: snapshot.sequenceNumber,
                  falResponseId: snapshot.falResponseId,
                  errorMessage: snapshot.error?.message ?? r.errorMessage,
                  snapshot,
                  updatedAt: snapshot.updatedAt,
                };
              }),
            };
          },
        );
        if (isTerminalRunState(snapshot.state)) {
          void queryClient.invalidateQueries({
            queryKey: ["conversation", activeRunConversationId],
          });
          void queryClient.invalidateQueries({ queryKey: ["usage"] });
          void queryClient.invalidateQueries({ queryKey: ["conversations"] });
          eventSource.close();
        }
      } catch {
        // Ignore malformed SSE payload
      }
    });

    eventSource.addEventListener("run.state", (event) => {
      try {
        const payload = JSON.parse(
          (event as MessageEvent<string>).data,
        ) as {
          runId: string;
          state: RunState;
          sequenceNumber: number;
          updatedAt: string;
        };
        setLiveMessage(`Run status: ${payload.state.replace(/_/g, " ")}`);
        queryClient.setQueryData<ConversationDetail>(
          ["conversation", activeRunConversationId],
          (prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              runs: prev.runs.map((r) =>
                r.id === payload.runId
                  ? {
                      ...r,
                      state: payload.state,
                      sequenceNumber: Math.max(
                        r.sequenceNumber,
                        payload.sequenceNumber,
                      ),
                      updatedAt: payload.updatedAt,
                    }
                  : r,
              ),
            };
          },
        );
        if (isTerminalRunState(payload.state)) {
          void queryClient.invalidateQueries({
            queryKey: ["conversation", activeRunConversationId],
          });
          void queryClient.invalidateQueries({ queryKey: ["usage"] });
          void queryClient.invalidateQueries({ queryKey: ["conversations"] });
          eventSource.close();
        }
      } catch {
        // Ignore malformed SSE payload
      }
    });

    eventSource.onerror = () => {
      setSseReconnecting(true);
    };

    return () => {
      eventSource.close();
      setSseReconnecting(false);
    };
  }, [activeRunId, activeRunConversationId, queryClient]);

  // Send prompt mutation (creates conversation if needed, then creates run)
  const sendPromptMutation = useMutation({
    mutationFn: async (promptText: string) => {
      let convId = activeConversationId;
      if (!convId) {
        const created = await createConversation(
          promptText.slice(0, 60).trim() || "New Studio Session",
        );
        convId = created.id;
        setActiveConversationId(convId);
      }
      const hasDirectionControls = Object.values(directionControls).some(
        (v) => v !== undefined && v !== false,
      );
      return createRun(convId, {
        prompt: promptText,
        idempotencyKey: makeIdempotencyKey(),
        ...(editingArtifact ? { parentArtifactId: editingArtifact.id } : {}),
        ...(attachments.length > 0 ? { attachmentUrls: attachments } : {}),
        ...(hasDirectionControls ? { directionControls } : {}),
      });
    },
    onSuccess: (data) => {
      setActionError(null);
      setPrompt("");
      setEditingArtifact(null);
      setAttachments([]);
      setLiveMessage("Run queued");
      void queryClient.invalidateQueries({
        queryKey: ["conversation", data.conversationId],
      });
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
      void queryClient.invalidateQueries({ queryKey: ["usage"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof Error ? err.message : "Could not start generation.",
      );
    },
  });

  const answerMutation = useMutation({
    mutationFn: ({
      runId,
      inputRequestId,
      answer,
    }: {
      runId: string;
      inputRequestId: string;
      answer: AgentAnswer;
    }) =>
      submitAnswer(runId, {
        inputRequestId,
        idempotencyKey: makeIdempotencyKey(),
        answer,
      }),
    onSuccess: () => {
      setActionError(null);
      setLiveMessage("Answer submitted, resuming run");
      if (activeConversationId) {
        void queryClient.invalidateQueries({
          queryKey: ["conversation", activeConversationId],
        });
      }
    },
    onError: (err) => {
      setActionError(
        err instanceof Error ? err.message : "Could not submit answer.",
      );
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (runId: string) => cancelRun(runId, "Cancelled by user"),
    onSuccess: () => {
      setActionError(null);
      setLiveMessage("Cancelling run; charges already incurred remain");
      if (activeConversationId) {
        void queryClient.invalidateQueries({
          queryKey: ["conversation", activeConversationId],
        });
      }
    },
    onError: (err) => {
      setActionError(
        err instanceof Error ? err.message : "Could not cancel run.",
      );
    },
  });

  const retryMutation = useMutation({
    mutationFn: (runId: string) => retryRun(runId),
    onSuccess: () => {
      setActionError(null);
      setLiveMessage("Retrying run");
      if (activeConversationId) {
        void queryClient.invalidateQueries({
          queryKey: ["conversation", activeConversationId],
        });
      }
      void queryClient.invalidateQueries({ queryKey: ["usage"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof Error ? err.message : "Could not retry run.",
      );
    },
  });

  const handleNewChat = () => {
    setActiveConversationId(null);
    setSelectedArtifact(null);
    setEditingArtifact(null);
    setAttachments([]);
    setActionError(null);
    setHistorySheetOpen(false);
  };

  const handleSelectConversation = (id: string) => {
    setActiveConversationId(id);
    setEditingArtifact(null);
    setActionError(null);
    setHistorySheetOpen(false);
  };

  const isGuest = Boolean(
    sessionQuery.data?.isAnonymous || usageQuery.data?.isGuest,
  );
  const guestTrial = usageQuery.data?.guestTrial;
  const isGuestTrialExhausted =
    isGuest &&
    guestTrial !== undefined &&
    (!guestTrial.canRun ||
      guestTrial.successfulTrials >= guestTrial.maxSuccessful);

  const handleEditArtifact = (item: SelectedArtifactItem) => {
    if (isGuest) {
      setSelectedArtifact(item);
      setCanvasSheetOpen(false);
      setGuestUpgradePrompt(
        "Editing results requires a free account. Sign up to keep your result and continue editing.",
      );
      return;
    }
    setEditingArtifact(item);
    setSelectedArtifact(item);
    setCanvasSheetOpen(false);
    document.getElementById("studio-prompt-input")?.focus();
  };

  const handleSignOut = async () => {
    await signOut();
    queryClient.clear();
    router.replace("/");
  };

  if (sessionQuery.isLoading || isSigningInAnon) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--studio-bg-canvas)] text-sm text-[var(--studio-text-secondary)]">
        Preparing Go Studio…
      </div>
    );
  }

  if (!sessionQuery.data) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--studio-bg-canvas)] p-6 text-center">
        <h1 className="text-lg font-semibold text-[var(--studio-text-primary)]">
          Sign in required
        </h1>
        <p className="text-sm text-[var(--studio-text-secondary)]">
          Please sign in to access your creative studio workspace.
        </p>
        <Button onClick={() => router.push("/login")}>Go to Sign in</Button>
      </main>
    );
  }

  const isOverBudget =
    !isGuest &&
    usageQuery.data !== undefined &&
    usageQuery.data.remainingNanoUsd <= 0;

  return (
    <div className="flex h-screen flex-col bg-[var(--studio-bg-canvas)] text-[var(--studio-text-primary)]">
      <LiveRegion message={liveMessage} />

      {/* Top Studio Header */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)] px-3 sm:px-4">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="lg:hidden"
            onClick={() => setHistorySheetOpen(true)}
            aria-label="Open conversation history"
          >
            <History className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Link
            href="/"
            className="flex items-center gap-2 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)]"
          >
            <span
              aria-hidden="true"
              className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--studio-accent)]"
            >
              <span className="h-2 w-2 rounded-full bg-white" />
            </span>
            <span className="text-[15px] font-semibold tracking-tight text-[var(--studio-text-primary)]">
              Go Studio
            </span>
          </Link>
          {activeRun && (
            <Badge tone="info" className="hidden sm:inline-flex">
              {activeRun.state.replace(/_/g, " ")}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isGuest ? (
            <>
              <Badge tone="accent" className="hidden sm:inline-flex">
                Guest trial
              </Badge>
              <Link href="/login?mode=signup&from=guest">
                <Button type="button" variant="primary" size="sm">
                  Create free account
                </Button>
              </Link>
              <Link href="/login">
                <Button type="button" variant="ghost" size="sm">
                  Sign in
                </Button>
              </Link>
            </>
          ) : (
            <>
              <span className="hidden text-xs text-[var(--studio-text-muted)] sm:inline">
                {sessionQuery.data.email}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleSignOut}
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Sign out</span>
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="lg:hidden"
            onClick={() => setCanvasSheetOpen(true)}
            aria-label="Open canvas preview"
          >
            <PanelRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </header>

      {/* 3-Pane Workspace */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)_320px]">
        {/* Left History Sidebar (Desktop) */}
        <aside
          aria-label="History and budget"
          className="hidden min-h-0 border-r border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)] lg:block"
        >
          <HistorySidebar
            conversations={conversationsQuery.data ?? []}
            activeConversationId={activeConversationId}
            onSelectConversation={handleSelectConversation}
            onNewChat={handleNewChat}
            usage={usageQuery.data}
            usageLoading={usageQuery.isLoading}
            isLoadingConversations={conversationsQuery.isLoading}
            isGuest={isGuest}
          />
        </aside>

        {/* Center Thread & Composer */}
        <main className="flex min-h-0 flex-col bg-[var(--studio-bg-canvas)]">
          {/* Offline / Reconnecting Banner */}
          {(!isOnline || sseReconnecting) && (
            <div
              role="status"
              className="flex items-center gap-2 border-b border-[var(--studio-warning)]/30 bg-[var(--studio-warning-bg)] px-4 py-2 text-xs text-[#fcd34d]"
            >
              <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {!isOnline
                  ? "You are offline. Existing results remain visible and will resume when reconnected."
                  : "Reconnecting to live stream… your work is safe and will resume without resending."}
              </span>
            </div>
          )}

          {/* Guest Trial Banner */}
          {isGuest && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--studio-accent)]/20 bg-[var(--studio-accent-muted)] px-4 py-2 text-xs text-[var(--studio-text-primary)]"
            >
              <span>
                {isGuestTrialExhausted
                  ? "Free image trial complete. Sign up to continue creating, editing, and animating."
                  : "Guest trial: 1 free image · Sign up to unlock video, edits & history."}
              </span>
              <Link
                href="/login?mode=signup&from=guest"
                className="font-semibold text-[var(--studio-accent)] underline hover:text-[var(--studio-accent-hover)]"
              >
                Create free account →
              </Link>
            </div>
          )}

          {/* Guest Upgrade Prompt (e.g. clicking Edit as guest) */}
          {guestUpgradePrompt && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-[#fde68a] bg-[var(--studio-warning-bg)] px-4 py-2 text-xs text-[#92400e]"
            >
              <span>{guestUpgradePrompt}</span>
              <div className="flex items-center gap-3">
                <Link
                  href="/login?mode=signup&from=guest"
                  className="font-semibold underline hover:text-[#78350f]"
                >
                  Sign up free
                </Link>
                <button
                  type="button"
                  onClick={() => setGuestUpgradePrompt(null)}
                  className="underline hover:text-[#78350f]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Over Budget Banner */}
          {isOverBudget && usageQuery.data && (
            <div
              role="alert"
              className="flex items-center gap-2 border-b border-[#fecaca] bg-[var(--studio-danger-bg)] px-4 py-2 text-xs text-[#b91c1c]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Budget limit reached ({formatNanoUsd(usageQuery.data.settledNanoUsd)}{" "}
                of {formatNanoUsd(usageQuery.data.budgetLimitNanoUsd)}). New
                runs are paused until your budget is increased.
              </span>
            </div>
          )}

          {/* Action Error Banner */}
          {actionError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 border-b border-[#fecaca] bg-[var(--studio-danger-bg)] px-4 py-2 text-xs text-[#b91c1c]"
            >
              <span>{actionError}</span>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="underline hover:text-[#7f1d1d]"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Scrollable Thread */}
          <div className="flex-1 overflow-y-auto px-4 py-6">
            <div className="mx-auto max-w-3xl space-y-6">
              {!activeConversationId || (detail && detail.runs.length === 0) ? (
                <StarterCards
                  disabled={isOverBudget || sendPromptMutation.isPending}
                  onSelectPreset={(presetPrompt) => {
                    setPrompt(presetPrompt);
                    sendPromptMutation.mutate(presetPrompt);
                  }}
                />
              ) : detailQuery.isLoading ? (
                <p className="text-center text-sm text-[var(--studio-text-muted)]">
                  Loading conversation…
                </p>
              ) : detail ? (
                detail.runs.map((run) => (
                  <RunCard
                    key={run.id}
                    run={run}
                    artifacts={detail.artifacts}
                    inputRequests={detail.inputRequests}
                    selectedArtifactId={selectedArtifact?.id ?? null}
                    onSelectArtifact={(item) => setSelectedArtifact(item)}
                    onEditArtifact={handleEditArtifact}
                    onSubmitAnswer={(runId, inputRequestId, answer) =>
                      answerMutation.mutate({ runId, inputRequestId, answer })
                    }
                    onCancelRun={(runId) => cancelMutation.mutate(runId)}
                    onRetryRun={(runId) => retryMutation.mutate(runId)}
                    isAnswering={answerMutation.isPending}
                    isCancelling={cancelMutation.isPending}
                    isRetrying={retryMutation.isPending}
                  />
                ))
              ) : null}
              <div ref={threadEndRef} />
            </div>
          </div>

          {/* Composer */}
          <Composer
            prompt={prompt}
            onPromptChange={setPrompt}
            editingArtifact={editingArtifact}
            onClearEditingArtifact={() => setEditingArtifact(null)}
            attachments={attachments}
            onAddAttachment={(url) =>
              setAttachments((prev) =>
                prev.includes(url) ? prev : [...prev, url],
              )
            }
            onRemoveAttachment={(url) =>
              setAttachments((prev) => prev.filter((u) => u !== url))
            }
            directionControls={directionControls}
            onDirectionControlsChange={setDirectionControls}
            onSubmit={() => {
              const trimmed = prompt.trim();
              if (!trimmed) return;
              sendPromptMutation.mutate(trimmed);
            }}
            isSubmitting={sendPromptMutation.isPending}
            hasActiveRun={Boolean(activeRun)}
            isOverBudget={isOverBudget}
            isGuestExhausted={isGuestTrialExhausted}
          />
        </main>

        {/* Right Canvas Panel (Desktop) */}
        <aside
          aria-label="Canvas preview"
          className="hidden min-h-0 border-l border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)] lg:block"
        >
          <CanvasPanel
            selectedArtifact={selectedArtifact}
            allArtifacts={allArtifacts}
            onSelectArtifact={setSelectedArtifact}
            onEditArtifact={handleEditArtifact}
          />
        </aside>
      </div>

      {/* Mobile Sheets */}
      <Sheet
        open={historySheetOpen}
        onClose={() => setHistorySheetOpen(false)}
        title="History & Budget"
        side="left"
      >
        <HistorySidebar
          conversations={conversationsQuery.data ?? []}
          activeConversationId={activeConversationId}
          onSelectConversation={handleSelectConversation}
          onNewChat={handleNewChat}
          usage={usageQuery.data}
          usageLoading={usageQuery.isLoading}
          isLoadingConversations={conversationsQuery.isLoading}
          isGuest={isGuest}
        />
      </Sheet>

      <Sheet
        open={canvasSheetOpen}
        onClose={() => setCanvasSheetOpen(false)}
        title="Canvas Preview"
        side="right"
      >
        <CanvasPanel
          selectedArtifact={selectedArtifact}
          allArtifacts={allArtifacts}
          onSelectArtifact={setSelectedArtifact}
          onEditArtifact={handleEditArtifact}
        />
      </Sheet>
    </div>
  );
}
