"use client";

import * as React from "react";

export function StudioPreviewParallax() {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const frameRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mediaQuery.matches) {
      if (frameRef.current) {
        frameRef.current.style.transform = "none";
      }
      return;
    }

    let rafId = 0;

    const updateParallax = () => {
      rafId = 0;
      const container = containerRef.current;
      const frame = frameRef.current;
      if (!container || !frame) return;

      const rect = container.getBoundingClientRect();
      const viewportHeight = window.innerHeight || 1;
      const centerOffset = rect.top + rect.height / 2 - viewportHeight / 2;
      const normalized = Math.max(-1, Math.min(1, centerOffset / viewportHeight));
      const translateY = normalized * 18;
      frame.style.transform = `translate3d(0, ${translateY.toFixed(2)}px, 0)`;
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateParallax);
      }
    };

    const onMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches && frameRef.current) {
        frameRef.current.style.transform = "none";
      } else {
        onScroll();
      }
    };

    updateParallax();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    mediaQuery.addEventListener("change", onMotionChange);

    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      mediaQuery.removeEventListener("change", onMotionChange);
    };
  }, []);

  return (
    <figure ref={containerRef} className="mx-auto w-full max-w-6xl">
      <div
        ref={frameRef}
        className="landing-parallax-target landing-frame-shadow overflow-hidden rounded-xl border border-[var(--landing-border)] bg-white will-change-transform sm:rounded-2xl"
      >
        {/* Whisper-thin integrated window chrome matching the warm light studio canvas */}
        <div className="flex h-8 items-center justify-between border-b border-[var(--landing-border)] bg-[#F3F2EE] px-3 sm:h-9 sm:px-4">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="h-2 w-2 rounded-full bg-[#d4d2c9] sm:h-2.5 sm:w-2.5" />
            <span className="h-2 w-2 rounded-full bg-[#d4d2c9] sm:h-2.5 sm:w-2.5" />
            <span className="h-2 w-2 rounded-full bg-[#d4d2c9] sm:h-2.5 sm:w-2.5" />
          </div>
          <span className="text-[11px] font-medium tracking-wide text-[var(--landing-muted)]">
            go-studio / studio
          </span>
          <span className="w-8 sm:w-10" aria-hidden="true" />
        </div>

        <div className="relative bg-[#FAFAF7]">
          <img
            src="/landing/studio-preview.png"
            alt="Real Go Studio workspace showing conversation history, starter briefs, direction controls, and canvas preview."
            width={1440}
            height={900}
            className="block h-auto w-full"
          />
        </div>
      </div>

      <figcaption className="mt-4 text-center text-xs text-[var(--landing-muted)]">
        Actual /studio workspace, nothing generated.
      </figcaption>
    </figure>
  );
}
