import type { Metadata } from "next";
import { Geist, Newsreader } from "next/font/google";
import * as React from "react";
import { DemoModeBanner, DemoModeProvider } from "../components/DemoModeBanner";
import { QueryProvider } from "../components/QueryProvider";
import "../styles/globals.css";

export const dynamic = "force-dynamic";

const newsreader = Newsreader({
  subsets: ["latin"],
  weight: ["400", "500"],
  style: ["normal", "italic"],
  variable: "--font-newsreader",
  display: "swap",
});

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Go Studio",
  description:
    "Multi-turn creative studio for image, video, and layered visual direction.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const isDemoMode = process.env.DEMO_MODE === "true";

  return (
    <html
      lang="en"
      className={`${newsreader.variable} ${geist.variable}`}
    >
      <body className="min-h-screen bg-[var(--studio-bg-canvas)] text-[var(--studio-text-primary)] antialiased">
        <DemoModeProvider enabled={isDemoMode}>
          <DemoModeBanner />
          <QueryProvider>{children}</QueryProvider>
        </DemoModeProvider>
      </body>
    </html>
  );
}
