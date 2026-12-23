"use client";

import * as React from "react";
import Link from "next/link";
import { Badge } from "@repo/ui";
import { formatNanoUsd, type UsageSummary } from "./types";

export interface UsageMeterProps {
  usage: UsageSummary | undefined;
  isLoading?: boolean;
}

export function UsageMeter({ usage, isLoading }: UsageMeterProps) {
  if (isLoading || !usage) {
    return (
      <div className="rounded-[var(--studio-radius-md)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] p-3">
        <div className="flex items-center justify-between text-xs text-[var(--studio-text-muted)]">
          <span>Studio budget</span>
          <span>Loading…</span>
        </div>
      </div>
    );
  }

  if (usage.isGuest) {
    const used = usage.guestTrial?.successfulTrials ?? 0;
    const max = usage.guestTrial?.maxSuccessful ?? 1;
    const exhausted =
      usage.guestTrial !== undefined &&
      (!usage.guestTrial.canRun || used >= max);

    return (
      <div
        className="space-y-2 rounded-[var(--studio-radius-md)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] p-3"
        aria-label="Guest trial status"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--studio-text-secondary)]">
            Guest trial
          </span>
          <Badge tone={exhausted ? "warning" : "accent"}>
            {used}/{max} free image
          </Badge>
        </div>
        <p className="text-[11px] text-[var(--studio-text-muted)]">
          Sign up to unlock video, layered edits, and saved history.
        </p>
        <Link
          href="/login?mode=signup&from=guest"
          className="block text-[11px] font-medium text-[var(--studio-accent-hover)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)] rounded"
        >
          Create free account →
        </Link>
      </div>
    );
  }

  const activeReservedNano = Math.max(
    0,
    usage.reservedNanoUsd - usage.releasedNanoUsd - usage.settledNanoUsd,
  );
  const usedNano = usage.settledNanoUsd + activeReservedNano;
  const limitNano = Math.max(1, usage.budgetLimitNanoUsd);
  const ratio = Math.min(100, Math.round((usedNano / limitNano) * 100));
  const isOverBudget = usage.remainingNanoUsd <= 0;
  const isNearLimit = !isOverBudget && ratio >= 80;

  return (
    <div
      className="rounded-[var(--studio-radius-md)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] p-3 space-y-2"
      aria-label="Usage and budget meter"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--studio-text-secondary)]">
          Studio budget
        </span>
        {isOverBudget ? (
          <Badge tone="danger">Over budget</Badge>
        ) : isNearLimit ? (
          <Badge tone="warning">{ratio}% used</Badge>
        ) : (
          <Badge tone="neutral">{ratio}% used</Badge>
        )}
      </div>

      <div
        role="progressbar"
        aria-label="Budget utilization"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={ratio}
        className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--studio-bg-muted)]"
      >
        <div
          className={`h-full transition-all ${
            isOverBudget
              ? "bg-[var(--studio-danger)]"
              : isNearLimit
                ? "bg-[var(--studio-warning)]"
                : "bg-[var(--studio-accent)]"
          }`}
          style={{ width: `${ratio}%` }}
        />
      </div>

      <div className="flex items-center justify-between text-[11px] text-[var(--studio-text-muted)]">
        <span>
          {formatNanoUsd(usage.settledNanoUsd)} spent
          {activeReservedNano > 0
            ? ` (+${formatNanoUsd(activeReservedNano)} held)`
            : ""}
        </span>
        <span>{formatNanoUsd(usage.budgetLimitNanoUsd)} limit</span>
      </div>

      <Link
        href="/usage"
        className="block text-[11px] font-medium text-[var(--studio-accent-hover)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)] rounded"
      >
        View usage &amp; ledger →
      </Link>
    </div>
  );
}
