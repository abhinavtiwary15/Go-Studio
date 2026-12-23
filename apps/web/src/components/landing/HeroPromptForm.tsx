"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Sparkles } from "lucide-react";

const QUICK_PROMPTS = [
  {
    label: "Product shot",
    prompt:
      "Minimalist ceramic pour-over kettle on warm travertine stone, soft morning window light.",
  },
  {
    label: "Editorial portrait",
    prompt:
      "Natural editorial portrait in a sunlit studio wearing a charcoal blazer with shallow depth.",
  },
  {
    label: "Quiet interior",
    prompt:
      "Reading corner with pale oak shelving, linen armchair, and afternoon shadow play.",
  },
  {
    label: "Still life",
    prompt:
      "Pressed botanical stem cast in soft overcast daylight against handmade cotton paper.",
  },
] as const;

export function HeroPromptForm() {
  const router = useRouter();
  const [promptDraft, setPromptDraft] = React.useState("");

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = promptDraft.trim();
    if (trimmed) {
      router.push(`/studio?prompt=${encodeURIComponent(trimmed)}`);
    } else {
      router.push("/studio");
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-3.5">
      <form
        onSubmit={handleSubmit}
        className="landing-prompt-shadow w-full rounded-[28px] border border-[var(--landing-border)] bg-[var(--landing-surface)]/95 p-2 backdrop-blur-sm sm:rounded-full"
      >
        <label htmlFor="landing-prompt-input" className="sr-only">
          Describe what you want to create
        </label>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 pl-1.5 pr-2 sm:gap-3 sm:pl-2.5">
            <span
              aria-hidden="true"
              className="landing-orb flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white sm:h-9 sm:w-9"
            >
              <Sparkles className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={2} />
            </span>
            <input
              id="landing-prompt-input"
              type="text"
              value={promptDraft}
              onChange={(event) => setPromptDraft(event.target.value)}
              placeholder="Describe what you want to make..."
              className="landing-sans h-10 w-full min-w-0 bg-transparent text-sm text-[var(--landing-ink)] placeholder:text-[var(--landing-muted)] focus:outline-none sm:h-11 sm:text-[15px]"
            />
          </div>
          <button
            type="submit"
            className="landing-focus inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--landing-accent)] px-5 text-sm font-medium text-white transition-colors hover:bg-[var(--landing-accent-hover)]"
          >
            <span>Try once free</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </form>

      <div
        className="flex flex-wrap items-center justify-center gap-1.5 px-1"
        aria-label="Quick prompt suggestions"
      >
        {QUICK_PROMPTS.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => setPromptDraft(item.prompt)}
            className="landing-focus rounded-full border border-[var(--landing-border)] bg-[var(--landing-surface)]/80 px-3 py-1 text-xs font-medium text-[var(--landing-muted)] backdrop-blur-sm transition-colors hover:border-[var(--landing-accent)]/40 hover:bg-white hover:text-[var(--landing-ink)]"
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}
