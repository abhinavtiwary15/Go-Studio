"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Sparkles } from "lucide-react";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@repo/ui";
import { fetchSession, fetchUsage } from "../../components/studio/api";
import { formatNanoUsd } from "../../components/studio/types";

export default function UsagePage() {
  const router = useRouter();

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

  const usageQuery = useQuery({
    queryKey: ["usage"],
    queryFn: fetchUsage,
    enabled: Boolean(sessionQuery.data && !sessionQuery.data.isAnonymous),
  });

  if (sessionQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--studio-bg-canvas)] text-sm text-[var(--studio-text-secondary)]">
        Loading Usage &amp; Budget…
      </div>
    );
  }

  if (!sessionQuery.data || sessionQuery.data.isAnonymous) {
    return null;
  }

  const usage = usageQuery.data;
  const entries = usage?.entries ?? [];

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
            <h1 className="text-sm font-semibold">Usage &amp; Budget</h1>
          </div>
        </div>
        <Link
          href="/library"
          className="text-xs font-medium text-[var(--studio-accent-hover)] hover:underline"
        >
          Asset Library
        </Link>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
        {usageQuery.isLoading || !usage ? (
          <p className="text-sm text-[var(--studio-text-muted)]">
            Loading budget summary…
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardContent className="space-y-1 p-4">
                  <p className="text-xs text-[var(--studio-text-secondary)]">
                    Budget Cap
                  </p>
                  <p className="text-xl font-semibold">
                    {formatNanoUsd(usage.budgetLimitNanoUsd)}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="space-y-1 p-4">
                  <p className="text-xs text-[var(--studio-text-secondary)]">
                    Settled Spend
                  </p>
                  <p className="text-xl font-semibold">
                    {formatNanoUsd(usage.settledNanoUsd)}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="space-y-1 p-4">
                  <p className="text-xs text-[var(--studio-text-secondary)]">
                    Active Reserved
                  </p>
                  <p className="text-xl font-semibold">
                    {formatNanoUsd(usage.reservedNanoUsd)}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="space-y-1 p-4">
                  <p className="text-xs text-[var(--studio-text-secondary)]">
                    Remaining
                  </p>
                  <p className="text-xl font-semibold">
                    {formatNanoUsd(Math.max(0, usage.remainingNanoUsd))}
                  </p>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Ledger Entries</CardTitle>
                <Badge tone="neutral">{entries.length} recent</Badge>
              </CardHeader>
              <CardContent className="p-0">
                {entries.length === 0 ? (
                  <p className="p-4 text-xs text-[var(--studio-text-muted)]">
                    No ledger entries yet. Run a generation to see reservations
                    and settlements here.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] text-[var(--studio-text-secondary)]">
                        <tr>
                          <th scope="col" className="px-4 py-2.5 font-medium">
                            Type
                          </th>
                          <th scope="col" className="px-4 py-2.5 font-medium">
                            Reserved
                          </th>
                          <th scope="col" className="px-4 py-2.5 font-medium">
                            Settled
                          </th>
                          <th scope="col" className="px-4 py-2.5 font-medium">
                            Released
                          </th>
                          <th scope="col" className="px-4 py-2.5 font-medium">
                            Note
                          </th>
                          <th scope="col" className="px-4 py-2.5 font-medium">
                            Time
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--studio-border-subtle)]">
                        {entries.map((entry) => (
                          <tr key={entry.id}>
                            <td className="px-4 py-2.5">
                              <Badge
                                tone={
                                  entry.entryType === "settle"
                                    ? "success"
                                    : entry.entryType === "reserve"
                                      ? "info"
                                      : "neutral"
                                }
                              >
                                {entry.entryType}
                              </Badge>
                            </td>
                            <td className="px-4 py-2.5 font-mono">
                              {formatNanoUsd(entry.reservedNanoUsd)}
                            </td>
                            <td className="px-4 py-2.5 font-mono">
                              {formatNanoUsd(entry.settledNanoUsd)}
                            </td>
                            <td className="px-4 py-2.5 font-mono">
                              {formatNanoUsd(entry.releasedNanoUsd)}
                            </td>
                            <td className="px-4 py-2.5 text-[var(--studio-text-secondary)]">
                              {entry.note ?? "-"}
                            </td>
                            <td className="px-4 py-2.5 text-[var(--studio-text-muted)]">
                              {new Date(entry.createdAt).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
