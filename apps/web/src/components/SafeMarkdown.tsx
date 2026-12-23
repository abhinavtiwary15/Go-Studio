"use client";

import * as React from "react";
import DOMPurify from "isomorphic-dompurify";
import { marked } from "marked";
import { SafeMarkdown as BaseSafeMarkdown } from "@repo/ui";

function parseAndSanitizeMarkdown(markdown: string): string {
  const rawHtml = marked.parse(markdown, {
    async: false,
    breaks: true,
    gfm: true,
  });
  return DOMPurify.sanitize(typeof rawHtml === "string" ? rawHtml : "", {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form"],
    FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover"],
  });
}

export function SafeMarkdown({
  content,
  className,
}: {
  content: string;
  className?: string;
}) {
  return (
    <BaseSafeMarkdown
      content={content}
      parseAndSanitize={parseAndSanitizeMarkdown}
      className={className}
    />
  );
}
