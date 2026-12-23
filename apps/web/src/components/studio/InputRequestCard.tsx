"use client";

import * as React from "react";
import { Check, HelpCircle, ShieldAlert, X } from "lucide-react";
import type { AgentAnswer, AgentInputRequest } from "@repo/domain";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input } from "@repo/ui";

export interface InputRequestCardProps {
  inputRequestId: string;
  request: AgentInputRequest;
  isSubmitting?: boolean;
  onSubmit: (inputRequestId: string, answer: AgentAnswer) => void;
}

export function InputRequestCard({
  inputRequestId,
  request,
  isSubmitting = false,
  onSubmit,
}: InputRequestCardProps) {
  const [selectedByQuestion, setSelectedByQuestion] = React.useState<
    Record<string, string[]>
  >({});
  const [textByQuestion, setTextByQuestion] = React.useState<
    Record<string, string>
  >({});

  if (request.kind === "approval") {
    return (
      <Card className="border-[var(--studio-warning)]/40 bg-[var(--studio-warning-bg)]/30">
        <CardHeader className="border-[var(--studio-warning)]/20">
          <div className="flex items-center gap-2">
            <ShieldAlert
              className="h-4 w-4 text-[var(--studio-warning)]"
              aria-hidden="true"
            />
            <CardTitle>Approval required</CardTitle>
          </div>
          <Badge tone="warning">Review</Badge>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-[var(--studio-text-primary)]">
            {request.prompt}
          </p>
          <div className="rounded-[var(--studio-radius-md)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)] px-3 py-2 text-xs text-[var(--studio-text-secondary)]">
            <span>
              Action target: <strong className="text-[var(--studio-text-primary)]">{request.target.item_id}</strong> (rev {request.target.revision})
            </span>
            <span className="block mt-0.5 text-[var(--studio-text-muted)]">
              Actual cost is metered against your studio budget upon completion.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={isSubmitting}
              onClick={() =>
                onSubmit(inputRequestId, {
                  kind: "approval",
                  decision: "approve",
                })
              }
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Approve
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={isSubmitting}
              onClick={() =>
                onSubmit(inputRequestId, {
                  kind: "approval",
                  decision: "reject",
                })
              }
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Reject
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const toggleOption = (
    questionId: string,
    optionId: string,
    multiple: boolean,
  ) => {
    setSelectedByQuestion((prev) => {
      const current = prev[questionId] ?? [];
      if (!multiple) {
        return { ...prev, [questionId]: [optionId] };
      }
      const exists = current.includes(optionId);
      return {
        ...prev,
        [questionId]: exists
          ? current.filter((id) => id !== optionId)
          : [...current, optionId],
      };
    });
  };

  const handleClarificationSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const answers = request.questions.map((q) => {
      const selected = selectedByQuestion[q.id] ?? [];
      const text = textByQuestion[q.id]?.trim();
      return {
        question_id: q.id,
        selected_option_ids: selected,
        ...(text ? { text } : {}),
      };
    });
    onSubmit(inputRequestId, {
      kind: "answers",
      answers,
    });
  };

  return (
    <Card className="border-[var(--studio-accent)]/40 bg-[var(--studio-accent-muted)]/30">
      <CardHeader className="border-[var(--studio-accent)]/20">
        <div className="flex items-center gap-2">
          <HelpCircle
            className="h-4 w-4 text-[var(--studio-accent-hover)]"
            aria-hidden="true"
          />
          <CardTitle>Quick clarification</CardTitle>
        </div>
        <Badge tone="accent">Input needed</Badge>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleClarificationSubmit} className="space-y-4">
          {request.prompt && (
            <p className="text-sm text-[var(--studio-text-primary)]">
              {request.prompt}
            </p>
          )}
          {request.questions.map((q) => {
            const selected = selectedByQuestion[q.id] ?? [];
            return (
              <fieldset key={q.id} className="space-y-2">
                <legend className="text-xs font-medium text-[var(--studio-text-secondary)]">
                  {q.text}
                  {q.multiple ? " (select one or more)" : ""}
                </legend>
                {q.options.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {q.options.map((opt) => {
                      const isSelected = selected.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => toggleOption(q.id, opt.id, q.multiple)}
                          className={`rounded-[var(--studio-radius-md)] border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)] ${
                            isSelected
                              ? "border-[var(--studio-accent)] bg-[var(--studio-accent)] text-white"
                              : "border-[var(--studio-border-strong)] bg-[var(--studio-bg-surface)] text-[var(--studio-text-primary)] hover:bg-[var(--studio-bg-elevated)]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}
                {q.allow_text && (
                  <Input
                    aria-label={`Additional details for ${q.text}`}
                    placeholder="Or type your preference…"
                    value={textByQuestion[q.id] ?? ""}
                    onChange={(e) =>
                      setTextByQuestion((prev) => ({
                        ...prev,
                        [q.id]: e.target.value,
                      }))
                    }
                  />
                )}
              </fieldset>
            );
          })}
          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={isSubmitting}
            >
              Submit answer
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
