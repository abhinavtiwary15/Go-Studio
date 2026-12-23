import { isTerminalRunState, type RunEvent } from "@repo/domain";
import { assertOwnedRun } from "@repo/db";
import { requireSessionUser } from "@/lib/server/auth";
import { ensureDbReady, getEventBus } from "@/lib/server/db";
import { jsonError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

function formatSseMessage(event: string, data: unknown, id?: number): string {
  const lines: string[] = [];
  if (id !== undefined) {
    lines.push(`id: ${id}`);
  }
  lines.push(`event: ${event}`);
  lines.push(`data: ${JSON.stringify(data)}`);
  return `${lines.join("\n")}\n\n`;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireSessionUser(req);
    const { id: runId } = await context.params;
    const db = await ensureDbReady();
    const run = await assertOwnedRun(db, runId, user.id);

    const url = new URL(req.url);
    const lastEventIdHeader = req.headers.get("last-event-id");
    const lastSeqParam = url.searchParams.get("lastSeq");
    const lastSeenSeq = Number.parseInt(
      lastEventIdHeader ?? lastSeqParam ?? "-1",
      10,
    );

    const eventBus = getEventBus();
    const encoder = new TextEncoder();

    let unsubscribe: (() => Promise<void>) | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let closed = false;

    const cleanup = async () => {
      if (closed) return;
      closed = true;
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      if (unsubscribe) {
        const fn = unsubscribe;
        unsubscribe = null;
        await fn().catch(() => undefined);
      }
    };

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const enqueue = (chunk: string) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            void cleanup();
          }
        };

        // Send immediate snapshot or state on connect/reconnect
        if (run.snapshot && run.sequenceNumber > lastSeenSeq) {
          enqueue(
            formatSseMessage("run.snapshot", run.snapshot, run.sequenceNumber),
          );
        } else if (run.sequenceNumber > lastSeenSeq || lastSeenSeq < 0) {
          enqueue(
            formatSseMessage(
              "run.state",
              {
                runId: run.id,
                state: run.state,
                sequenceNumber: run.sequenceNumber,
                updatedAt: run.updatedAt.toISOString(),
              },
              run.sequenceNumber,
            ),
          );
        }

        if (isTerminalRunState(run.state)) {
          await cleanup();
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
          return;
        }

        unsubscribe = await eventBus.subscribe(`run:${runId}`, (payload) => {
          if (closed || !payload || typeof payload !== "object") return;
          const evt = payload as RunEvent;
          if (evt.event === "run.snapshot") {
            enqueue(
              formatSseMessage(
                "run.snapshot",
                evt.data,
                evt.data.sequenceNumber,
              ),
            );
            if (isTerminalRunState(evt.data.state)) {
              void cleanup().then(() => {
                try {
                  controller.close();
                } catch {
                  // Already closed
                }
              });
            }
          } else if (evt.event === "run.state") {
            enqueue(
              formatSseMessage(
                "run.state",
                evt.data,
                evt.data.sequenceNumber,
              ),
            );
            if (isTerminalRunState(evt.data.state)) {
              void cleanup().then(() => {
                try {
                  controller.close();
                } catch {
                  // Already closed
                }
              });
            }
          } else if (evt.event === "run.error") {
            enqueue(formatSseMessage("run.error", evt.data));
          }
        });

        heartbeatTimer = setInterval(() => {
          enqueue(
            formatSseMessage("heartbeat", {
              timestamp: new Date().toISOString(),
            }),
          );
        }, 15_000);

        req.signal.addEventListener("abort", () => {
          void cleanup().then(() => {
            try {
              controller.close();
            } catch {
              // Already closed
            }
          });
        });
      },
      async cancel() {
        await cleanup();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
