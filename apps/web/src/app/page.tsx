import * as React from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { HeroPromptForm } from "../components/landing/HeroPromptForm";
import { StudioPreviewParallax } from "../components/landing/StudioPreviewParallax";

interface ExamplePrompt {
  id: string;
  title: string;
  category: string;
  description: string;
  prompt: string;
  note: string;
}

const EXAMPLE_PROMPTS: ExamplePrompt[] = [
  {
    id: "product-photo",
    title: "Product photo",
    category: "Example prompt · Still 4:5",
    description:
      "Matte black ceramic pour-over kettle on warm travertine stone with soft morning window light.",
    prompt:
      "Create a minimalist studio product photograph of a matte black ceramic pour-over kettle on warm travertine stone, soft morning window light.",
    note: "Guest trial eligible",
  },
  {
    id: "headshot",
    title: "Headshot",
    category: "Example prompt · Portrait",
    description:
      "Natural editorial portrait in a sunlit studio wearing a charcoal blazer with shallow depth.",
    prompt:
      "Create a warm editorial headshot of a creative director in a sunlit studio wearing a charcoal blazer, soft natural window light.",
    note: "Guest trial eligible",
  },
  {
    id: "animate-photo",
    title: "Animate a photo",
    category: "Example prompt · Video",
    description:
      "Subtle camera push-in over neon rain reflecting on wet Tokyo cobblestones at night.",
    prompt:
      "Animate a cinematic poster of neon rain reflecting on wet Tokyo cobblestones at night with a gentle camera push-in.",
    note: "Free account required",
  },
  {
    id: "editorial-interior",
    title: "Editorial interior",
    category: "Example prompt · Architecture",
    description:
      "Quiet reading corner with pale oak shelving, linen armchair, and afternoon shadow play.",
    prompt:
      "Photograph a quiet architectural reading corner with pale oak shelving, a bouclé linen armchair, and diagonal late-afternoon sunlight on limewash walls.",
    note: "Guest trial eligible",
  },
  {
    id: "book-cover",
    title: "Book cover",
    category: "Example prompt · Still life",
    description:
      "Pressed botanical stem cast in soft overcast daylight against handmade cotton paper.",
    prompt:
      "Create a minimalist still-life photograph of a single dried eucalyptus stem resting on textured warm cotton paper, soft overcast daylight, generous negative space for typography.",
    note: "Guest trial eligible",
  },
  {
    id: "campaign-poster",
    title: "Campaign poster",
    category: "Example prompt · Direction",
    description:
      "Coastal horizon at dusk with muted slate water and calm pale sand tones for wide layouts.",
    prompt:
      "Create a wide editorial landscape photograph of a calm coastal horizon at dusk with muted sky blue clouds, pale sand, and soft atmospheric mist.",
    note: "Guest trial eligible",
  },
];

const STEPS = [
  {
    number: "01",
    title: "Describe",
    body: "Write what you want in plain language. Add aspect ratio, camera, or lighting notes only when you care to steer them.",
  },
  {
    number: "02",
    title: "Approve",
    body: "Ambiguous briefs get a short clarifying question first. Costly actions like video always pause for your approval before running.",
  },
  {
    number: "03",
    title: "Refine",
    body: "Every generated image or clip becomes a layer you can revise, branch, and compare inside the same studio thread.",
  },
];

const GUEST_LIMITS = [
  "1 free still image",
  "Up to 3 attempts",
  "5 MiB image upload",
  "No video generation",
];

const ACCOUNT_LIMITS = [
  "Layered edits and follow-up turns",
  "Video generation with spend approval",
  "Saved thread history and asset library",
  "Transparent usage ledger",
];

export default function LandingPage() {
  return (
    <div className="landing-theme min-h-screen overflow-x-clip bg-[var(--landing-bg)] text-[var(--landing-ink)]">
      {/* 1. Slim sticky navigation */}
      <header className="sticky top-0 z-40 border-b border-[var(--landing-border)] bg-[#FAFAF7]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            href="/"
            className="landing-focus flex shrink-0 items-center gap-2.5 rounded-full py-1 pr-2"
          >
            <span
              aria-hidden="true"
              className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--landing-accent)]"
            >
              <span className="h-2 w-2 rounded-full bg-white" />
            </span>
            <span className="text-[15px] font-semibold tracking-tight text-[var(--landing-ink)]">
              Go Studio
            </span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-7 md:flex"
          >
            <a
              href="#examples"
              className="landing-focus rounded text-sm text-[var(--landing-muted)] transition-colors hover:text-[var(--landing-ink)]"
            >
              Examples
            </a>
            <a
              href="#how-it-works"
              className="landing-focus rounded text-sm text-[var(--landing-muted)] transition-colors hover:text-[var(--landing-ink)]"
            >
              How it works
            </a>
            <a
              href="#limits"
              className="landing-focus rounded text-sm text-[var(--landing-muted)] transition-colors hover:text-[var(--landing-ink)]"
            >
              Limits
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/login"
              className="landing-focus inline-flex h-9 items-center justify-center whitespace-nowrap rounded-full border border-[var(--landing-border)] bg-[var(--landing-surface)] px-3.5 text-sm font-medium text-[var(--landing-ink)] transition-colors hover:border-[#cfcdc6] sm:px-4"
            >
              Sign in
            </Link>
            <Link
              href="/studio"
              className="landing-focus inline-flex h-9 items-center justify-center whitespace-nowrap rounded-full bg-[var(--landing-accent)] px-3.5 text-sm font-medium text-white transition-colors hover:bg-[var(--landing-accent-hover)] sm:px-4"
            >
              Try once free
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* 2. Centered hero over painterly sky/blush/sand horizon image */}
        <section
          aria-labelledby="hero-heading"
          className="relative flex min-h-[480px] items-center justify-center overflow-x-clip px-4 py-12 sm:min-h-[520px] sm:px-6 md:min-h-[560px] md:py-16"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto h-[480px] w-full max-w-[1440px] -translate-y-1/2 overflow-hidden sm:h-[520px] md:h-[560px]"
            style={{
              WebkitMaskImage:
                "radial-gradient(ellipse 72% 68% at 50% 52%, #000 38%, rgba(0,0,0,0.6) 66%, transparent 98%)",
              maskImage:
                "radial-gradient(ellipse 72% 68% at 50% 52%, #000 38%, rgba(0,0,0,0.6) 66%, transparent 98%)",
            }}
          >
            <img
              src="/landing/hero-horizon.jpg"
              alt=""
              width={1440}
              height={810}
              className="h-full w-full object-cover object-center opacity-85"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#FAFAF7]/55 via-[#FAFAF7]/20 to-[#FAFAF7]/80" />
          </div>

          <div className="relative mx-auto flex max-w-4xl flex-col items-center text-center">
            <h1
              id="hero-heading"
              className="landing-serif max-w-[300px] text-balance text-[2.625rem] font-normal leading-[1] tracking-[-0.025em] text-[var(--landing-ink)] sm:max-w-none sm:text-[4.25rem] md:text-[5.5rem]"
            >
              Say what you want to see.
            </h1>

            <p className="mt-6 max-w-md text-balance text-[15px] leading-relaxed text-[var(--landing-muted)] sm:max-w-lg sm:text-[17px]">
              A calm studio for image and video direction that clarifies your
              brief, asks approval first, and refines every result as a layer.
            </p>

            <div className="mt-9 w-full sm:mt-11">
              <HeroPromptForm />
            </div>

            <p className="mt-5 text-xs text-[var(--landing-muted)]">
              Nothing runs until you send inside the studio. Guest trial
              includes 1 free still image.
            </p>
          </div>
        </section>

        {/* 3. Hairline-bordered grid of honest example prompts */}
        <section
          id="examples"
          aria-labelledby="examples-heading"
          className="px-4 pb-12 pt-4 sm:px-6 md:pb-16 md:pt-6"
        >
          <div className="mx-auto max-w-6xl">
            <div className="mb-6 flex flex-col gap-2 md:mb-7 md:flex-row md:items-end md:justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-[0.08em] text-[var(--landing-muted)]">
                  Examples
                </p>
                <h2
                  id="examples-heading"
                  className="landing-serif mt-1.5 text-[1.875rem] font-normal leading-[1.1] tracking-[-0.02em] text-[var(--landing-ink)] sm:text-[2.375rem]"
                >
                  Example prompts to open in the studio
                </h2>
              </div>
              <p className="max-w-sm text-sm leading-relaxed text-[var(--landing-muted)] md:pb-0.5">
                Starter briefs only, not pre-rendered gallery outputs. Selecting
                one pre-fills the composer without running a generation.
              </p>
            </div>

            <div className="grid grid-cols-1 border-l border-t border-[#ECEBE6] md:grid-cols-2 lg:grid-cols-3">
              {EXAMPLE_PROMPTS.map((item) => (
                <Link
                  key={item.id}
                  href={`/studio?prompt=${encodeURIComponent(item.prompt)}`}
                  className="landing-focus group flex h-full flex-col justify-between gap-4 border-b border-r border-[#ECEBE6] bg-transparent p-5 transition-colors hover:bg-white/80 sm:p-6"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-[var(--landing-muted)]">
                        {item.category}
                      </span>
                      <ArrowUpRight
                        className="h-4 w-4 shrink-0 text-[var(--landing-muted)] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[var(--landing-accent)]"
                        aria-hidden="true"
                      />
                    </div>
                    <h3 className="landing-serif text-[1.3125rem] font-medium leading-snug tracking-[-0.015em] text-[var(--landing-ink)]">
                      {item.title}
                    </h3>
                    <p className="text-sm leading-relaxed text-[var(--landing-muted)]">
                      {item.description}
                    </p>
                  </div>

                  <span className="text-xs text-[var(--landing-muted)]">
                    {item.note}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* 4. Large preview of the real studio inside a clean rounded browser frame */}
        <section
          aria-labelledby="studio-preview-heading"
          className="border-t border-[#ECEBE6] px-2.5 py-12 sm:px-6 md:py-16"
        >
          <div className="mx-auto max-w-6xl">
            <div className="mb-6 max-w-2xl px-1.5 sm:mb-7 sm:px-0">
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-[var(--landing-muted)]">
                Inside the workspace
              </p>
              <h2
                id="studio-preview-heading"
                className="landing-serif mt-1.5 text-[1.875rem] font-normal leading-[1.1] tracking-[-0.02em] text-[var(--landing-ink)] sm:text-[2.375rem]"
              >
                One thread, live canvas, clear controls
              </h2>
            </div>
            <StudioPreviewParallax />
          </div>
        </section>

        {/* 5. Three short editorial steps with hairline separators */}
        <section
          id="how-it-works"
          aria-labelledby="how-heading"
          className="border-t border-[#ECEBE6] px-4 py-12 sm:px-6 md:py-16"
        >
          <div className="mx-auto max-w-6xl">
            <p className="text-xs font-medium uppercase tracking-[0.08em] text-[var(--landing-muted)]">
              How it works
            </p>
            <h2
              id="how-heading"
              className="landing-serif mt-1.5 text-[1.875rem] font-normal leading-[1.1] tracking-[-0.02em] text-[var(--landing-ink)] sm:text-[2.375rem]"
            >
              Three quiet steps from prompt to finished frame
            </h2>

            <div className="mt-8 grid grid-cols-1 gap-8 border-t border-[#ECEBE6] pt-8 md:grid-cols-3 md:gap-10">
              {STEPS.map((step) => (
                <div key={step.number} className="space-y-2">
                  <span className="text-xs font-medium tracking-[0.08em] text-[var(--landing-muted)]">
                    {step.number}
                  </span>
                  <h3 className="landing-serif text-[1.5rem] font-medium leading-tight tracking-[-0.015em] text-[var(--landing-ink)]">
                    {step.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-[var(--landing-muted)]">
                    {step.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. Plain statement of guest and account limits + final CTA */}
        <section
          id="limits"
          aria-labelledby="limits-heading"
          className="border-t border-[var(--landing-border)] px-4 py-12 sm:px-6 md:py-16"
        >
          <div className="mx-auto max-w-6xl">
            <div className="max-w-2xl">
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-[var(--landing-muted)]">
                Limits
              </p>
              <h2
                id="limits-heading"
                className="landing-serif mt-1.5 text-[1.875rem] font-normal leading-[1.1] tracking-[-0.02em] text-[var(--landing-ink)] sm:text-[2.375rem]"
              >
                Clear limits before you start
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-[var(--landing-muted)] sm:text-[15px]">
                Try Go Studio without signing up. Create a free account when you
                want multi-turn edits, video approvals, or saved history.
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 border-l border-t border-[var(--landing-border)] md:grid-cols-2">
              <div className="border-b border-r border-[var(--landing-border)] p-5 sm:p-6">
                <h3 className="landing-serif text-[1.5rem] font-medium leading-tight text-[var(--landing-ink)]">
                  Guest trial
                </h3>
                <p className="mt-1 text-sm text-[var(--landing-muted)]">
                  No sign-in or card required.
                </p>
                <ul className="mt-4 space-y-2.5 border-t border-[var(--landing-border)] pt-4 text-sm text-[var(--landing-ink)]">
                  {GUEST_LIMITS.map((line) => (
                    <li key={line} className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--landing-muted)]"
                      />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="border-b border-r border-[var(--landing-border)] bg-[var(--landing-surface)] p-5 sm:p-6">
                <h3 className="landing-serif text-[1.5rem] font-medium leading-tight text-[var(--landing-ink)]">
                  Free account
                </h3>
                <p className="mt-1 text-sm text-[var(--landing-muted)]">
                  Sign in to save threads and unlock full direction tools.
                </p>
                <ul className="mt-4 space-y-2.5 border-t border-[var(--landing-border)] pt-4 text-sm text-[var(--landing-ink)]">
                  {ACCOUNT_LIMITS.map((line) => (
                    <li key={line} className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--landing-accent)]"
                      />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Final CTA */}
            <div className="mt-12 flex flex-col items-center border-t border-[var(--landing-border)] pt-12 text-center">
              <h2 className="landing-serif text-[2rem] font-normal leading-[1.08] tracking-[-0.02em] text-[var(--landing-ink)] sm:text-[2.75rem]">
                Ready for your first frame?
              </h2>
              <p className="mt-2.5 max-w-md text-sm leading-relaxed text-[var(--landing-muted)] sm:text-[15px]">
                Open the studio with your guest image trial, or sign in to keep
                every revision.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/studio"
                  className="landing-focus inline-flex h-11 items-center justify-center rounded-full bg-[var(--landing-accent)] px-6 text-sm font-medium text-white transition-colors hover:bg-[var(--landing-accent-hover)]"
                >
                  Try once free
                </Link>
                <Link
                  href="/login"
                  className="landing-focus inline-flex h-11 items-center justify-center rounded-full border border-[var(--landing-border)] bg-[var(--landing-surface)] px-6 text-sm font-medium text-[var(--landing-ink)] transition-colors hover:border-[#cfcdc6]"
                >
                  Sign in
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Small footer */}
      <footer className="border-t border-[var(--landing-border)] px-4 py-6 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 text-xs text-[var(--landing-muted)] sm:flex-row">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full bg-[var(--landing-accent)]"
            />
            <span className="font-medium text-[var(--landing-ink)]">
              Go Studio
            </span>
            <span>·</span>
            <span>Multi-turn creative direction</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-5">
            <a
              href="#examples"
              className="landing-focus rounded transition-colors hover:text-[var(--landing-ink)]"
            >
              Examples
            </a>
            <a
              href="#how-it-works"
              className="landing-focus rounded transition-colors hover:text-[var(--landing-ink)]"
            >
              How it works
            </a>
            <a
              href="#limits"
              className="landing-focus rounded transition-colors hover:text-[var(--landing-ink)]"
            >
              Limits
            </a>
            <Link
              href="/login"
              className="landing-focus rounded transition-colors hover:text-[var(--landing-ink)]"
            >
              Sign in
            </Link>
            <Link
              href="/studio"
              className="landing-focus rounded transition-colors hover:text-[var(--landing-ink)]"
            >
              Studio
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
