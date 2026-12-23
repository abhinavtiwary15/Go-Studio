"use client";

import * as React from "react";
import Link from "next/link";
import { BarChart3, Images, MessageSquare, Plus } from "lucide-react";
import type { ConversationResponse } from "@repo/domain";
import { Button } from "@repo/ui";
import { UsageMeter } from "./UsageMeter";
import type { UsageSummary } from "./types";

export interface HistorySidebarProps {
  conversations: ConversationResponse[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  usage: UsageSummary | undefined;
  usageLoading?: boolean;
  isLoadingConversations?: boolean;
  isGuest?: boolean;
}

export function HistorySidebar({
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  usage,
  usageLoading,
  isLoadingConversations,
  isGuest = false,
}: HistorySidebarProps) {
  return (
    <div className="flex h-full flex-col justify-between gap-3 p-3">
      <div className="flex flex-col gap-3 min-h-0 flex-1">
        <Button
          type="button"
          variant="primary"
          size="md"
          onClick={onNewChat}
          className="w-full justify-start"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Chat
        </Button>

        <div className="flex flex-col gap-1 min-h-0 flex-1">
          <h2 className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--studio-text-muted)]">
            History
          </h2>
          <nav
            aria-label="Conversation history"
            className="flex-1 overflow-y-auto space-y-1 pr-0.5"
          >
            {isLoadingConversations ? (
              <p className="px-2 py-3 text-xs text-[var(--studio-text-muted)]">
                Loading conversations…
              </p>
            ) : conversations.length === 0 ? (
              <p className="px-2 py-3 text-xs text-[var(--studio-text-muted)]">
                No conversations yet. Start a new chat or pick a starter card.
              </p>
            ) : (
              conversations.map((conv) => {
                const isActive = conv.id === activeConversationId;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => onSelectConversation(conv.id)}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex w-full items-center gap-2 rounded-[var(--studio-radius-md)] px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)] ${
                      isActive
                        ? "bg-[var(--studio-bg-elevated)] text-[var(--studio-text-primary)] border border-[var(--studio-border-strong)]"
                        : "text-[var(--studio-text-secondary)] hover:bg-[var(--studio-bg-muted)] hover:text-[var(--studio-text-primary)] border border-transparent"
                    }`}
                  >
                    <MessageSquare
                      className="h-3.5 w-3.5 shrink-0 text-[var(--studio-text-muted)]"
                      aria-hidden="true"
                    />
                    <span className="truncate font-medium">
                      {conv.title || "Untitled session"}
                    </span>
                  </button>
                );
              })
            )}
          </nav>
        </div>
      </div>

      <div className="space-y-2">
        {!isGuest && (
          <div className="grid grid-cols-2 gap-1.5">
            <Link
              href="/library"
              className="flex items-center justify-center gap-1.5 rounded-[var(--studio-radius-md)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] px-2.5 py-2 text-xs font-medium text-[var(--studio-text-secondary)] hover:bg-[var(--studio-bg-hover)] hover:text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)]"
            >
              <Images className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Library</span>
            </Link>
            <Link
              href="/usage"
              className="flex items-center justify-center gap-1.5 rounded-[var(--studio-radius-md)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] px-2.5 py-2 text-xs font-medium text-[var(--studio-text-secondary)] hover:bg-[var(--studio-bg-hover)] hover:text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)]"
            >
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Usage</span>
            </Link>
          </div>
        )}
        <UsageMeter usage={usage} isLoading={usageLoading} />
      </div>
    </div>
  );
}
