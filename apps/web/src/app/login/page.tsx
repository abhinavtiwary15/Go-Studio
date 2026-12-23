"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card, CardContent, CardHeader, CardTitle, Input } from "@repo/ui";

type AuthMode = "signin" | "signup";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = React.useState<AuthMode>("signin");
  const [fromGuest, setFromGuest] = React.useState(false);
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "signup") {
      setMode("signup");
    }
    if (params.get("from") === "guest") {
      setFromGuest(true);
    }
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError("Please enter your email and password.");
      return;
    }
    if (mode === "signup" && !name.trim()) {
      setError("Please enter your name to create an account.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const endpoint =
        mode === "signin"
          ? "/api/auth/sign-in/email"
          : "/api/auth/sign-up/email";
      const payload =
        mode === "signin"
          ? { email: email.trim(), password }
          : { name: name.trim(), email: email.trim(), password };

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          message?: string;
          error?: { message?: string };
        } | null;
        setError(
          body?.message ??
            body?.error?.message ??
            (mode === "signin"
              ? "Invalid email or password."
              : "Could not create account. Please try again."),
        );
        return;
      }

      router.push("/studio");
      router.refresh();
    } catch {
      setError("Network error while signing in. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-x-clip bg-[var(--studio-bg-canvas)] px-4 py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
        style={{
          WebkitMaskImage:
            "radial-gradient(ellipse 75% 70% at 50% 45%, #000 35%, rgba(0,0,0,0.45) 68%, transparent 100%)",
          maskImage:
            "radial-gradient(ellipse 75% 70% at 50% 45%, #000 35%, rgba(0,0,0,0.45) 68%, transparent 100%)",
        }}
      >
        <img
          src="/landing/hero-horizon.jpg"
          alt=""
          width={1440}
          height={810}
          className="h-full w-full object-cover object-center opacity-70"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#FAFAF7]/50 via-[#FAFAF7]/35 to-[#FAFAF7]/85" />
      </div>

      <div className="relative w-full max-w-md space-y-6">
        <div className="flex flex-col items-center gap-2.5 text-center">
          <Link
            href="/"
            aria-label="Go Studio home"
            className="flex items-center gap-2.5 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)]"
          >
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--studio-accent)] shadow-sm"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-white" />
            </span>
          </Link>
          <h1
            className="text-3xl font-normal tracking-[-0.02em] text-[var(--studio-text-primary)]"
            style={{ fontFamily: "var(--studio-font-serif)" }}
          >
            Go Studio
          </h1>
          <p className="max-w-sm text-sm text-[var(--studio-text-secondary)]">
            {fromGuest
              ? "Create a free account to keep your guest result and unlock video, edits, and history"
              : "Your creative partner for layered image and video direction"}
          </p>
        </div>

        <Card className="rounded-2xl border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)]/95 shadow-[0_20px_50px_-24px_rgba(23,23,26,0.16)] backdrop-blur-sm">
          <CardHeader className="border-b border-[var(--studio-border-subtle)]">
            <CardTitle className="text-base font-medium">
              {mode === "signin" ? "Sign in to your studio" : "Create an account"}
            </CardTitle>
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="flex rounded-full border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "signin"}
                onClick={() => {
                  setMode("signin");
                  setError(null);
                }}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)] ${
                  mode === "signin"
                    ? "bg-[var(--studio-bg-surface)] text-[var(--studio-text-primary)] shadow-sm"
                    : "text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-primary)]"
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "signup"}
                onClick={() => {
                  setMode("signup");
                  setError(null);
                }}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-focus-ring)] ${
                  mode === "signup"
                    ? "bg-[var(--studio-bg-surface)] text-[var(--studio-text-primary)] shadow-sm"
                    : "text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-primary)]"
                }`}
              >
                Sign up
              </button>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {mode === "signup" && (
                <Input
                  label="Name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  placeholder="Alex Rivera"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              )}
              <Input
                label="Email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@studio.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <Input
                label="Password"
                name="password"
                type="password"
                autoComplete={
                  mode === "signin" ? "current-password" : "new-password"
                }
                placeholder="••••••••"
                hint="Minimum 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />

              {error && (
                <div
                  role="alert"
                  className="rounded-[var(--studio-radius-md)] border border-[#fecaca] bg-[var(--studio-danger-bg)] px-3 py-2 text-xs text-[#b91c1c]"
                >
                  {error}
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={submitting}
                className="w-full"
              >
                {mode === "signin" ? "Sign in" : "Create account"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
