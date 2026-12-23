import path from "node:path";
import { defineConfig } from "vitest/config";

const rootDir = path.resolve(import.meta.dirname, "../..");

export default defineConfig({
  resolve: {
    alias: {
      "@repo/agent": path.resolve(rootDir, "packages/agent/src/index.ts"),
      "@repo/db": path.resolve(rootDir, "packages/db/src/index.ts"),
      "@repo/domain": path.resolve(rootDir, "packages/domain/src/index.ts"),
      "@repo/worker": path.resolve(rootDir, "apps/worker/src/index.ts"),
      "@": path.resolve(rootDir, "apps/web/src"),
    },
  },
  test: {
    include: [
      "tests/integration/**/*.test.ts",
      "tests/load/**/*.test.ts",
    ],
    environment: "node",
    hookTimeout: 30_000,
    testTimeout: 30_000,
  },
});
