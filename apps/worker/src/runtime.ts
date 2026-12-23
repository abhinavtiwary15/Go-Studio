import crypto from "node:crypto";
import { ContextBuilder } from "@repo/agent";
import {
  artifacts,
  conversations,
  guestTrials,
  inputRequests,
  messages,
  runs,
  usageLedger,
  users,
  worldEntities,
  type AppDatabase,
} from "@repo/db";
import {
  canTransitionRunState,
  createLogger,
  isTerminalRunState,
  type AgentSnapshot,
  type RunEvent,
} from "@repo/domain";
import { fetchArtifactBytes } from "./storage.js";
import type {
  SubmitAnswerInput,
  WorkerRuntime,
  WorkerRuntimeConfig,
} from "./types.js";

function mimeToExt(mimeType: string | null | undefined): string {
  switch (mimeType) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/svg+xml":
      return "svg";
    case "video/mp4":
      return "mp4";
    case "application/pdf":
      return "pdf";
    default:
      return "bin";
  }
}

type DrizzleOps = Parameters<
  Extract<
    NonNullable<
      Parameters<AppDatabase["query"]["runs"]["findFirst"]>[0]
    >["where"],
    (...args: never[]) => unknown
  >
>[1];

const logger = createLogger("worker");
const KILL_SWITCH_MESSAGE = "Generation is temporarily paused by administrator";
const GUEST_VIDEO_BLOCKED_MESSAGE =
  "Video generation requires a free account. Sign up to animate photos.";
const VIDEO_PROMPT_RE = /\b(video|animate|animated|animation|mp4|motion|clip)\b/i;

function isKillSwitchActive(): boolean {
  return (
    process.env.AGENT_KILL_SWITCH === "true" ||
    process.env.GENERATION_ENABLED === "false"
  );
}

function snapshotContainsVideo(snapshot: AgentSnapshot): boolean {
  const allArtifacts = [...snapshot.artifacts, ...snapshot.finalArtifacts];
  for (const art of allArtifacts) {
    if (art.media_type === "video") return true;
    if (art.files?.some((f) => f.mime_type.startsWith("video/"))) return true;
  }
  for (const req of snapshot.pendingInputs) {
    if (req.kind === "approval" && /\bvideo\b/i.test(req.prompt)) {
      return true;
    }
  }
  return false;
}

function hasNonVideoArtifact(snapshot: AgentSnapshot): boolean {
  const items =
    snapshot.finalArtifacts.length > 0
      ? snapshot.finalArtifacts
      : snapshot.artifacts;
  return items.some(
    (art) =>
      art.media_type !== "video" &&
      !art.files?.some((f) => f.mime_type.startsWith("video/")),
  );
}

export function createWorkerRuntime(
  config: WorkerRuntimeConfig,
): WorkerRuntime {
  const { db, gateway, storage, eventBus } = config;
  const contextBuilder = new ContextBuilder();
  const inFlightRuns = new Map<string, Promise<void>>();
  let cachedOps: DrizzleOps | null = null;

  async function getOps(): Promise<DrizzleOps> {
    if (cachedOps) return cachedOps;
    let captured: DrizzleOps | null = null;
    await db.query.runs.findFirst({
      columns: { id: true },
      where: (_cols, ops) => {
        captured = ops;
        return ops.sql`false`;
      },
    });
    if (!captured) {
      throw new Error("Failed to initialize Drizzle query operators.");
    }
    cachedOps = captured;
    return captured;
  }

  async function publishEvent(runId: string, event: RunEvent): Promise<void> {
    await eventBus.publish(`run:${runId}`, event);
  }

  async function isGuestPolicyRun(
    run: typeof runs.$inferSelect,
  ): Promise<{ isGuest: boolean; allowVideo: boolean }> {
    const { eq } = await getOps();
    const [trial] = await db
      .select({ userId: guestTrials.userId })
      .from(guestTrials)
      .where(eq(guestTrials.userId, run.userId))
      .limit(1);

    if (trial) {
      return { isGuest: true, allowVideo: false };
    }

    const [user] = await db
      .select({ isAnonymous: users.isAnonymous })
      .from(users)
      .where(eq(users.id, run.userId))
      .limit(1);

    if (user?.isAnonymous) {
      return { isGuest: true, allowVideo: false };
    }

    const bodyAllowVideo = (run.requestBody as { allowVideo?: boolean })
      .allowVideo;
    return {
      isGuest: false,
      allowVideo: bodyAllowVideo !== false,
    };
  }

  async function settleGuestTrial(
    userId: string,
    state: AgentSnapshot["state"] | "failed" | "cancelled",
    snapshot?: AgentSnapshot,
  ): Promise<void> {
    const { eq } = await getOps();
    const [trial] = await db
      .select()
      .from(guestTrials)
      .where(eq(guestTrials.userId, userId))
      .limit(1);

    if (!trial) return;

    const succeeded =
      state === "completed" &&
      snapshot !== undefined &&
      hasNonVideoArtifact(snapshot);

    await db
      .update(guestTrials)
      .set({
        activeTrialRunId: null,
        successfulTrials: succeeded
          ? trial.successfulTrials + 1
          : trial.successfulTrials,
        updatedAt: new Date(),
      })
      .where(eq(guestTrials.userId, userId));
  }

  async function failByPolicy(
    run: typeof runs.$inferSelect,
    code: "KILL_SWITCH_ACTIVE" | "GUEST_VIDEO_BLOCKED",
    message: string,
  ): Promise<void> {
    const { and, eq } = await getOps();
    const now = new Date();
    await db
      .update(runs)
      .set({
        state: "failed",
        errorMessage: message,
        updatedAt: now,
        completedAt: now,
      })
      .where(eq(runs.id, run.id));

    const [existingRelease] = await db
      .select({ id: usageLedger.id })
      .from(usageLedger)
      .where(
        and(
          eq(usageLedger.runId, run.id),
          eq(usageLedger.entryType, "release"),
        ),
      )
      .limit(1);

    if (!existingRelease && Number(run.reservedNanoUsd) > 0) {
      await db.insert(usageLedger).values({
        id: crypto.randomUUID(),
        userId: run.userId,
        runId: run.id,
        conversationId: run.conversationId,
        entryType: "release",
        reservedNanoUsd: 0,
        settledNanoUsd: 0,
        releasedNanoUsd: Number(run.reservedNanoUsd),
        unpricedRequestCount: 0,
        note: message,
      });
    }

    await settleGuestTrial(run.userId, "failed");

    logger.warn({
      event:
        code === "KILL_SWITCH_ACTIVE"
          ? "worker.kill_switch_blocked"
          : "worker.guest_video_blocked",
      runId: run.id,
      userId: run.userId,
      conversationId: run.conversationId,
      code,
      status: "failed",
    });

    await publishEvent(run.id, {
      event: "run.error",
      data: {
        runId: run.id,
        code,
        message,
      },
    });
  }

  async function settleRunCost(
    runId: string,
    conversationId: string,
    userId: string,
    reservedNanoUsd: number,
    falConversationId: string | null,
  ): Promise<void> {
    const { and, eq, ne } = await getOps();
    const [existingSettle] = await db
      .select({ id: usageLedger.id })
      .from(usageLedger)
      .where(
        and(
          eq(usageLedger.runId, runId),
          eq(usageLedger.entryType, "settle"),
        ),
      )
      .limit(1);

    if (existingSettle) {
      return;
    }

    const summary = await gateway.costSummary({
      conversationId,
      falConversationId,
    });

    const otherRuns = await db
      .select({ settledNanoUsd: runs.settledNanoUsd })
      .from(runs)
      .where(and(eq(runs.conversationId, conversationId), ne(runs.id, runId)));

    const priorSettled = otherRuns.reduce(
      (sum, row) => sum + Number(row.settledNanoUsd ?? 0),
      0,
    );

    const settled = Math.max(0, summary.totalCostNanoUsd - priorSettled);
    const released = Math.max(0, reservedNanoUsd - settled);

    await db
      .update(runs)
      .set({
        settledNanoUsd: settled,
        updatedAt: new Date(),
      })
      .where(eq(runs.id, runId));

    await db.insert(usageLedger).values({
      id: crypto.randomUUID(),
      userId,
      runId,
      conversationId,
      entryType: "settle",
      reservedNanoUsd: 0,
      settledNanoUsd: settled,
      releasedNanoUsd: released,
      unpricedRequestCount: summary.unpricedRequestCount,
      note:
        summary.unpricedRequestCount > 0
          ? "Contains unpriced requests; flagged for review"
          : null,
    });
  }

  async function persistTerminalArtifactsAndMessage(
    run: typeof runs.$inferSelect,
    snapshot: AgentSnapshot,
  ): Promise<void> {
    const { and, eq } = await getOps();
    const items =
      snapshot.finalArtifacts.length > 0
        ? snapshot.finalArtifacts
        : snapshot.artifacts;

    for (const art of items) {
      const [existing] = await db
        .select({ id: artifacts.id })
        .from(artifacts)
        .where(
          and(
            eq(artifacts.runId, run.id),
            eq(artifacts.falArtifactId, art.id),
          ),
        )
        .limit(1);

      if (existing) continue;

      const primaryFile = art.files?.[0];
      let storageKey: string | null = null;
      const mimeType = primaryFile?.mime_type ?? null;
      const sourceUrl = primaryFile?.url ?? null;

      if (primaryFile?.url) {
        try {
          const { body, contentType } = await fetchArtifactBytes(
            primaryFile.url,
            primaryFile.mime_type,
          );
          const ext = mimeToExt(contentType);
          const key = `artifacts/${run.userId}/${run.conversationId}/${run.id}/${art.id}.${ext}`;
          const putResult = await storage.putObject({
            key,
            body,
            contentType,
          });
          storageKey = putResult.key;
        } catch {
          // Keep sourceUrl even if copying to object storage fails transiently
          storageKey = null;
        }
      }

      await db.insert(artifacts).values({
        id: crypto.randomUUID(),
        runId: run.id,
        conversationId: run.conversationId,
        userId: run.userId,
        parentArtifactId: run.requestBody.parentArtifactId ?? null,
        falArtifactId: art.id,
        kind: art.kind,
        mediaType: art.media_type ?? null,
        storageKey,
        sourceUrl,
        mimeType,
        metadata: (art.metadata as Record<string, unknown> | undefined) ?? null,
      });
    }

    if (snapshot.outputText.trim().length > 0) {
      const [existingMsg] = await db
        .select({ id: messages.id })
        .from(messages)
        .where(
          and(
            eq(messages.runId, run.id),
            eq(messages.role, "assistant"),
            eq(messages.sequenceNumber, snapshot.sequenceNumber),
          ),
        )
        .limit(1);

      if (!existingMsg) {
        await db.insert(messages).values({
          id: crypto.randomUUID(),
          conversationId: run.conversationId,
          runId: run.id,
          userId: run.userId,
          role: "assistant",
          content: {
            text: snapshot.outputText,
            output: snapshot.output,
          },
          sequenceNumber: snapshot.sequenceNumber,
        });
      }
    }
  }

  async function persistSnapshot(
    runId: string,
    snapshot: AgentSnapshot,
  ): Promise<void> {
    const { eq } = await getOps();
    const [run] = await db
      .select()
      .from(runs)
      .where(eq(runs.id, runId))
      .limit(1);

    if (!run || isTerminalRunState(run.state)) {
      return;
    }

    // Idempotent snapshot guard: only persist strictly newer sequence numbers
    if (snapshot.sequenceNumber <= run.sequenceNumber) {
      return;
    }

    const { allowVideo } = await isGuestPolicyRun(run);
    if (!allowVideo && snapshotContainsVideo(snapshot)) {
      const responseId = snapshot.falResponseId ?? run.falResponseId;
      if (responseId) {
        try {
          await gateway.cancel({
            runId: run.id,
            conversationId: run.conversationId,
            falResponseId: responseId,
          });
        } catch {
          // Best-effort remote cancel
        }
      }
      await failByPolicy(
        run,
        "GUEST_VIDEO_BLOCKED",
        GUEST_VIDEO_BLOCKED_MESSAGE,
      );
      return;
    }

    // Ensure valid state machine transitions if an intermediate 'submitted' step was skipped
    let currentState = run.state;
    if (
      currentState === "created" &&
      snapshot.state !== "submitted" &&
      snapshot.state !== "failed" &&
      snapshot.state !== "cancelled"
    ) {
      await db
        .update(runs)
        .set({
          state: "submitted",
          falResponseId: snapshot.falResponseId ?? run.falResponseId,
          updatedAt: new Date(),
        })
        .where(eq(runs.id, runId));
      currentState = "submitted";
    }

    if (
      currentState !== snapshot.state &&
      !canTransitionRunState(currentState, snapshot.state)
    ) {
      return;
    }

    const now = new Date();
    const terminal = isTerminalRunState(snapshot.state);

    await db
      .update(runs)
      .set({
        state: snapshot.state,
        sequenceNumber: snapshot.sequenceNumber,
        falResponseId: snapshot.falResponseId ?? run.falResponseId,
        snapshot,
        errorMessage: snapshot.error?.message ?? null,
        updatedAt: now,
        completedAt: terminal ? now : null,
      })
      .where(eq(runs.id, runId));

    if (
      snapshot.state === "waiting_for_input" &&
      snapshot.pendingInputs.length > 0
    ) {
      for (const req of snapshot.pendingInputs) {
        await db
          .insert(inputRequests)
          .values({
            id: crypto.randomUUID(),
            runId: run.id,
            conversationId: run.conversationId,
            userId: run.userId,
            falInputRequestId: req.id,
            kind: req.kind,
            status: req.status,
            prompt: req.prompt,
            payload: req,
            expiresAt: req.expires_at ? new Date(req.expires_at) : null,
          })
          .onConflictDoNothing({
            target: [inputRequests.runId, inputRequests.falInputRequestId],
          });
      }
    }

    if (terminal) {
      const [conv] = await db
        .select({ falConversationId: conversations.falConversationId })
        .from(conversations)
        .where(eq(conversations.id, run.conversationId))
        .limit(1);

      await persistTerminalArtifactsAndMessage(run, snapshot);
      await settleRunCost(
        run.id,
        run.conversationId,
        run.userId,
        Number(run.reservedNanoUsd),
        conv?.falConversationId ?? null,
      );
      await settleGuestTrial(run.userId, snapshot.state, snapshot);
    }

    await publishEvent(runId, {
      event: "run.snapshot",
      data: snapshot,
    });
  }

  async function runInternal(runId: string): Promise<void> {
    const { and, eq, inArray } = await getOps();
    const [run] = await db
      .select()
      .from(runs)
      .where(eq(runs.id, runId))
      .limit(1);

    if (!run || isTerminalRunState(run.state)) {
      return;
    }

    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, run.conversationId))
      .limit(1);

    if (!conv) {
      throw new Error(`Conversation '${run.conversationId}' not found for run '${runId}'.`);
    }

    try {
      const { allowVideo } = await isGuestPolicyRun(run);

      if (run.state === "created") {
        if (isKillSwitchActive()) {
          await failByPolicy(run, "KILL_SWITCH_ACTIVE", KILL_SWITCH_MESSAGE);
          return;
        }
        if (
          !allowVideo &&
          (VIDEO_PROMPT_RE.test(run.requestBody.prompt) ||
            run.requestBody.directionControls?.duration !== undefined ||
            run.requestBody.directionControls?.generateAudio === true)
        ) {
          await failByPolicy(
            run,
            "GUEST_VIDEO_BLOCKED",
            GUEST_VIDEO_BLOCKED_MESSAGE,
          );
          return;
        }
        const entityIds = run.requestBody.entityIds ?? [];
        const entities =
          entityIds.length > 0
            ? await db
                .select()
                .from(worldEntities)
                .where(
                  and(
                    eq(worldEntities.userId, run.userId),
                    inArray(worldEntities.id, entityIds),
                  ),
                )
            : [];

        const parentArtifact = run.requestBody.parentArtifactId
          ? (
              await db
                .select()
                .from(artifacts)
                .where(
                  and(
                    eq(artifacts.id, run.requestBody.parentArtifactId),
                    eq(artifacts.userId, run.userId),
                  ),
                )
                .limit(1)
            )[0] ?? null
          : null;

        const context = contextBuilder.build({
          prompt: run.requestBody.prompt,
          directionControls: run.requestBody.directionControls,
          entities,
          attachmentUrls: run.requestBody.attachmentUrls,
          allowVideo,
          parentArtifact: parentArtifact
            ? {
                id: parentArtifact.id,
                falArtifactId: parentArtifact.falArtifactId,
                mediaType: parentArtifact.mediaType,
                sourceUrl: parentArtifact.sourceUrl,
              }
            : null,
        });

        for await (const snapshot of gateway.start({
          runId: run.id,
          conversationId: run.conversationId,
          falConversationId: conv.falConversationId,
          idempotencyKey: run.idempotencyKey,
          allowVideo,
          context,
          onFalConversationId: async (falConversationId) => {
            await db
              .update(conversations)
              .set({ falConversationId, updatedAt: new Date() })
              .where(eq(conversations.id, conv.id));
          },
        })) {
          await persistSnapshot(run.id, snapshot);
        }
        return;
      }

      if (run.state === "waiting_for_input") {
        // Check if an input request has already been answered in DB and needs submission
        const [answeredReq] = await db
          .select()
          .from(inputRequests)
          .where(
            and(
              eq(inputRequests.runId, run.id),
              inArray(inputRequests.status, ["answered", "rejected"]),
            ),
          )
          .limit(1);

        if (answeredReq && answeredReq.answer && run.falResponseId) {
          if (isKillSwitchActive()) {
            await failByPolicy(run, "KILL_SWITCH_ACTIVE", KILL_SWITCH_MESSAGE);
            return;
          }
          const answeredSnap = await gateway.answer({
            runId: run.id,
            conversationId: run.conversationId,
            falResponseId: run.falResponseId,
            falConversationId: conv.falConversationId,
            inputRequestId: answeredReq.falInputRequestId,
            answer: answeredReq.answer,
            idempotencyKey:
              answeredReq.idempotencyKey ?? `ans_${answeredReq.id}`,
          });
          await persistSnapshot(run.id, answeredSnap);
          if (
            isTerminalRunState(answeredSnap.state) ||
            answeredSnap.state === "waiting_for_input"
          ) {
            return;
          }
        } else {
          return;
        }
      }

      // Resume submitted / running / cancelling run via stream
      if (run.falResponseId) {
        for await (const snapshot of gateway.stream({
          runId: run.id,
          conversationId: run.conversationId,
          falResponseId: run.falResponseId,
          falConversationId: conv.falConversationId,
        })) {
          await persistSnapshot(run.id, snapshot);
        }
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unexpected worker error";
      const [latest] = await db
        .select()
        .from(runs)
        .where(eq(runs.id, runId))
        .limit(1);

      if (latest && !isTerminalRunState(latest.state)) {
        await db
          .update(runs)
          .set({
            state: "failed",
            errorMessage: message,
            updatedAt: new Date(),
            completedAt: new Date(),
          })
          .where(eq(runs.id, runId));

        await settleRunCost(
          latest.id,
          latest.conversationId,
          latest.userId,
          Number(latest.reservedNanoUsd),
          conv.falConversationId,
        );
        await settleGuestTrial(latest.userId, "failed");

        logger.error({
          event: "worker.run_failed",
          runId,
          userId: latest.userId,
          conversationId: latest.conversationId,
          falResponseId: latest.falResponseId,
          status: "failed",
          error: err,
        });

        await publishEvent(runId, {
          event: "run.error",
          data: {
            runId,
            code: "WORKER_ERROR",
            message,
          },
        });
      }
    }
  }

  async function processRunById(runId: string): Promise<void> {
    const existing = inFlightRuns.get(runId);
    if (existing) {
      return existing;
    }
    const promise = runInternal(runId).finally(() => {
      inFlightRuns.delete(runId);
    });
    inFlightRuns.set(runId, promise);
    return promise;
  }

  async function submitAnswer(input: SubmitAnswerInput): Promise<void> {
    const { eq } = await getOps();
    const [run] = await db
      .select()
      .from(runs)
      .where(eq(runs.id, input.runId))
      .limit(1);

    if (!run) {
      throw new Error(`Run '${input.runId}' not found.`);
    }
    if (!run.falResponseId) {
      throw new Error(`Run '${input.runId}' has no falResponseId.`);
    }

    const [conv] = await db
      .select({ falConversationId: conversations.falConversationId })
      .from(conversations)
      .where(eq(conversations.id, run.conversationId))
      .limit(1);

    const [reqRow] = await db
      .select()
      .from(inputRequests)
      .where(eq(inputRequests.runId, input.runId))
      .then((rows) =>
        rows.filter(
          (r) =>
            r.id === input.inputRequestId ||
            r.falInputRequestId === input.inputRequestId,
        ),
      );

    if (!reqRow) {
      throw new Error(
        `InputRequest '${input.inputRequestId}' not found for run '${input.runId}'.`,
      );
    }

    const nextStatus =
      input.answer.kind === "approval" && input.answer.decision === "reject"
        ? "rejected"
        : "answered";

    if (reqRow.status === "pending") {
      await db
        .update(inputRequests)
        .set({
          status: nextStatus,
          answer: input.answer,
          idempotencyKey: input.idempotencyKey,
          answeredAt: new Date(),
        })
        .where(eq(inputRequests.id, reqRow.id));
    }

    if (isKillSwitchActive()) {
      await failByPolicy(run, "KILL_SWITCH_ACTIVE", KILL_SWITCH_MESSAGE);
      return;
    }

    const snapshot = await gateway.answer({
      runId: run.id,
      conversationId: run.conversationId,
      falResponseId: run.falResponseId,
      falConversationId: conv?.falConversationId ?? null,
      inputRequestId: reqRow.falInputRequestId,
      answer: input.answer,
      idempotencyKey: input.idempotencyKey,
    });

    await persistSnapshot(run.id, snapshot);

    if (
      !isTerminalRunState(snapshot.state) &&
      snapshot.state !== "waiting_for_input"
    ) {
      await processRunById(run.id);
    }
  }

  async function cancelRun(runId: string): Promise<void> {
    const { eq } = await getOps();
    const [run] = await db
      .select()
      .from(runs)
      .where(eq(runs.id, runId))
      .limit(1);

    if (!run || isTerminalRunState(run.state)) {
      return;
    }

    const [conv] = await db
      .select({ falConversationId: conversations.falConversationId })
      .from(conversations)
      .where(eq(conversations.id, run.conversationId))
      .limit(1);

    if (!run.falResponseId) {
      await db
        .update(runs)
        .set({
          state: "cancelled",
          updatedAt: new Date(),
          completedAt: new Date(),
        })
        .where(eq(runs.id, runId));

      await settleRunCost(
        run.id,
        run.conversationId,
        run.userId,
        Number(run.reservedNanoUsd),
        conv?.falConversationId ?? null,
      );
      await settleGuestTrial(run.userId, "cancelled");

      await publishEvent(runId, {
        event: "run.state",
        data: {
          runId,
          state: "cancelled",
          sequenceNumber: run.sequenceNumber,
          updatedAt: new Date().toISOString(),
        },
      });
      return;
    }

    const snapshot = await gateway.cancel({
      runId: run.id,
      conversationId: run.conversationId,
      falResponseId: run.falResponseId,
      falConversationId: conv?.falConversationId ?? null,
    });

    await persistSnapshot(run.id, snapshot);
  }

  async function sweepStuckRuns(): Promise<string[]> {
    const { and, eq, inArray } = await getOps();
    const unfinished = await db
      .select({ id: runs.id })
      .from(runs)
      .where(inArray(runs.state, ["created", "submitted", "running", "cancelling"]));

    const waitingWithAnswer = await db
      .select({ id: runs.id })
      .from(runs)
      .innerJoin(inputRequests, eq(inputRequests.runId, runs.id))
      .where(
        and(
          eq(runs.state, "waiting_for_input"),
          inArray(inputRequests.status, ["answered", "rejected"]),
        ),
      );

    const ids = Array.from(
      new Set([
        ...unfinished.map((r) => r.id),
        ...waitingWithAnswer.map((r) => r.id),
      ]),
    );

    for (const id of ids) {
      await processRunById(id);
    }

    return ids;
  }

  return {
    processRunById,
    submitAnswer,
    cancelRun,
    sweepStuckRuns,
  };
}

/**
 * Convenience helper for single-run execution in embedded or serverless contexts.
 */
export async function processRunById(
  runId: string,
  config: WorkerRuntimeConfig,
): Promise<void> {
  const runtime = createWorkerRuntime(config);
  await runtime.processRunById(runId);
}
