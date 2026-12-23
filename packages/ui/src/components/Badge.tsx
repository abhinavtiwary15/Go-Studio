import * as React from "react";
import { cn } from "../cn.js";

export type BadgeTone =
  | "neutral"
  | "accent"
  | "info"
  | "success"
  | "warning"
  | "danger";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral:
    "bg-[var(--studio-bg-muted)] text-[var(--studio-text-secondary)] border-[var(--studio-border-subtle)]",
  accent:
    "bg-[var(--studio-accent-muted)] text-[#1e40af] border-[var(--studio-accent)]/25",
  info: "bg-[var(--studio-info-bg)] text-[#1e40af] border-[#bfdbfe]",
  success:
    "bg-[var(--studio-success-bg)] text-[#166534] border-[#bbf7d0]",
  warning:
    "bg-[var(--studio-warning-bg)] text-[#92400e] border-[#fde68a]",
  danger:
    "bg-[var(--studio-danger-bg)] text-[#b91c1c] border-[#fecaca]",
};

export function Badge({
  className,
  tone = "neutral",
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
        TONE_CLASSES[tone],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
