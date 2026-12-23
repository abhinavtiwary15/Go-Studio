"use client";

import * as React from "react";

const DemoModeContext = React.createContext<boolean>(false);

export function DemoModeProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: React.ReactNode;
}) {
  return (
    <DemoModeContext.Provider value={enabled}>
      {children}
    </DemoModeContext.Provider>
  );
}

export function useDemoMode(): boolean {
  return React.useContext(DemoModeContext);
}

export function DemoModeBanner() {
  const enabled = useDemoMode();
  if (!enabled) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-[#fde68a] bg-[#fffbeb] px-4 py-1.5 text-center text-xs font-medium text-[#92400e]"
    >
      Demo mode: results are simulated
    </div>
  );
}
