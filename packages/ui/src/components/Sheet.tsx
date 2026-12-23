"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "../cn.js";

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  side?: "left" | "right";
  children: React.ReactNode;
}

export function Sheet({
  open,
  onClose,
  title,
  side = "left",
  children,
}: SheetProps) {
  const panelRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    panelRef.current?.focus();
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-xs"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className={cn(
          "relative z-10 flex h-full w-80 max-w-[85vw] flex-col border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)] text-[var(--studio-text-primary)] shadow-2xl focus:outline-none",
          side === "left" ? "mr-auto border-r" : "ml-auto border-l",
        )}
      >
        <div className="flex items-center justify-between border-b border-[var(--studio-border-subtle)] px-4 py-3">
          <h2 className="text-sm font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="rounded-[var(--studio-radius-sm)] p-1.5 text-[var(--studio-text-secondary)] hover:bg-[var(--studio-bg-muted)] hover:text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
