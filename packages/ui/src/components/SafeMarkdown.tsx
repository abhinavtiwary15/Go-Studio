import * as React from "react";
import { cn } from "../cn.js";

export interface SafeMarkdownProps {
  content: string;
  /**
   * Required sanitizer+parser function (e.g. DOMPurify.sanitize(marked.parse(md)))
   * so raw HTML is never injected without DOMPurify sanitization.
   */
  parseAndSanitize?: (markdown: string) => string;
  className?: string;
}

export function SafeMarkdown({
  content,
  parseAndSanitize,
  className,
}: SafeMarkdownProps) {
  if (!parseAndSanitize) {
    return (
      <div
        className={cn(
          "whitespace-pre-wrap text-sm leading-relaxed text-[var(--studio-text-primary)]",
          className,
        )}
      >
        {content}
      </div>
    );
  }

  const sanitizedHtml = parseAndSanitize(content);
  return (
    <div
      className={cn(
        "prose prose-invert prose-sm max-w-none break-words text-[var(--studio-text-primary)]",
        "prose-p:my-1.5 prose-headings:my-2 prose-ul:my-1.5 prose-ol:my-1.5 prose-li:my-0.5",
        "prose-code:rounded prose-code:bg-[var(--studio-bg-muted)] prose-code:px-1 prose-code:py-0.5 prose-code:text-xs",
        "prose-a:text-[var(--studio-accent-hover)] prose-a:underline",
        className,
      )}
      dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
    />
  );
}
