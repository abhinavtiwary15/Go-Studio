"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink, Images, Pencil, Sparkles } from "lucide-react";
import { Badge, Button, Card, CardContent } from "@repo/ui";
import { fetchArtifacts, fetchSession } from "../../components/studio/api";
import { resolveArtifactUrl } from "../../components/studio/types";

type MediaFilter = "all" | "image" | "video";

export default function LibraryPage() {
  const router = useRouter();
  const [filter, setFilter] = React.useState<MediaFilter>("all");

  const sessionQuery = useQuery({
    queryKey: ["session"],
    queryFn: fetchSession,
  });

  React.useEffect(() => {
    if (sessionQuery.isSuccess) {
      if (!sessionQuery.data) {
        router.replace("/login");
      } else if (sessionQuery.data.isAnonymous) {
        router.replace("/login?mode=signup&from=guest");
      }
    }
  }, [sessionQuery.isSuccess, sessionQuery.data, router]);

  const artifactsQuery = useQuery({
    queryKey: ["artifacts"],
    queryFn: fetchArtifacts,
    enabled: Boolean(sessionQuery.data && !sessionQuery.data.isAnonymous),
  });

  const filtered = React.useMemo(() => {
    const list = artifactsQuery.data ?? [];
    if (filter === "all") return list;
    return list.filter((a) => {
      const isVideo =
        a.mediaType === "video" || a.mimeType?.startsWith("video/");
      return filter === "video" ? isVideo : !isVideo;
    });
  }, [artifactsQuery.data, filter]);

  if (sessionQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--studio-bg-canvas)] text-sm text-[var(--studio-text-secondary)]">
        Loading Asset Library…
      </div>
    );
  }

  if (!sessionQuery.data || sessionQuery.data.isAnonymous) {
    return null;
  }

  return (
    <div className="min-h-screen bg-[var(--studio-bg-canvas)] text-[var(--studio-text-primary)]">
      <header className="flex h-12 items-center justify-between border-b border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)] px-4">
        <div className="flex items-center gap-3">
          <Link
            href="/studio"
            className="inline-flex items-center gap-1.5 rounded-[var(--studio-radius-sm)] px-2 py-1 text-xs font-medium text-[var(--studio-text-secondary)] hover:bg-[var(--studio-bg-muted)] hover:text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Studio
          </Link>
          <div className="flex items-center gap-2">
            <Sparkles
              className="h-4 w-4 text-[var(--studio-accent-hover)]"
              aria-hidden="true"
            />
            <h1 className="text-sm font-semibold">Asset Library</h1>
          </div>
        </div>
        <Link
          href="/usage"
          className="text-xs font-medium text-[var(--studio-accent-hover)] hover:underline"
        >
          Usage &amp; Budget
        </Link>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Generated Media</h2>
            <p className="text-xs text-[var(--studio-text-secondary)]">
              Browse your generated images and videos, or jump back into any
              thread to edit a layer.
            </p>
          </div>

          <div
            role="group"
            aria-label="Filter assets by media type"
            className="flex items-center gap-1.5 rounded-[var(--studio-radius-md)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)] p-1"
          >
            {(["all", "image", "video"] as const).map((kind) => (
              <Button
                key={kind}
                type="button"
                size="sm"
                variant={filter === kind ? "primary" : "ghost"}
                aria-pressed={filter === kind}
                onClick={() => setFilter(kind)}
              >
                {kind === "all"
                  ? "All"
                  : kind === "image"
                    ? "Images"
                    : "Videos"}
              </Button>
            ))}
          </div>
        </div>

        {artifactsQuery.isLoading ? (
          <p className="text-sm text-[var(--studio-text-muted)]">
            Loading assets…
          </p>
        ) : filtered.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
              <Images
                className="h-8 w-8 text-[var(--studio-text-muted)]"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-[var(--studio-text-primary)]">
                No assets found
              </p>
              <p className="text-xs text-[var(--studio-text-secondary)]">
                Create an image or video in the studio to see it here.
              </p>
              <Link href="/">
                <Button variant="primary" size="sm">
                  Open Studio
                </Button>
              </Link>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((artifact) => {
              const url = resolveArtifactUrl(artifact);
              const isVideo =
                artifact.mediaType === "video" ||
                artifact.mimeType?.startsWith("video/");
              return (
                <Card key={artifact.id} className="overflow-hidden">
                  <div className="bg-black/50">
                    {isVideo ? (
                      <video
                        src={url}
                        controls
                        preload="metadata"
                        aria-label={`Asset video ${artifact.id}`}
                        className="aspect-video w-full object-contain"
                      />
                    ) : (
                      <img
                        src={url}
                        alt={`Generated asset ${artifact.id}`}
                        loading="lazy"
                        className="aspect-square w-full object-cover"
                      />
                    )}
                  </div>
                  <CardContent className="space-y-3 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone="neutral">
                        {isVideo ? "Video" : "Image"}
                      </Badge>
                      <span className="text-[11px] text-[var(--studio-text-muted)]">
                        {new Date(artifact.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link
                        href={`/studio?conversationId=${encodeURIComponent(artifact.conversationId)}&editArtifactId=${encodeURIComponent(artifact.id)}`}
                        className="flex-1"
                      >
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          className="w-full"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit in chat
                        </Button>
                      </Link>
                      <Link
                        href={`/studio?conversationId=${encodeURIComponent(artifact.conversationId)}`}
                      >
                        <Button type="button" variant="secondary" size="sm">
                          <ExternalLink
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          Open conversation
                        </Button>
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
