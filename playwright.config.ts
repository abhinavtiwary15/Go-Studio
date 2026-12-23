import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const port = 3100;
const baseURL = `http://localhost:${port}`;
const tempRoot = path.join(os.tmpdir(), `go-studio-e2e-${process.pid}`);
const pgliteDir = path.join(tempRoot, "pglite").replace(/\\/g, "/");
const storageDir = path.join(tempRoot, "storage").replace(/\\/g, "/");

const pnpmCmd =
  process.platform === "win32"
    ? "C:\\Users\\abhin\\AppData\\Roaming\\npm\\pnpm.cmd"
    : "pnpm";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: {
    timeout: 20_000,
  },
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `${pnpmCmd} --filter @repo/web exec next dev -p ${port}`,
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: `pglite://${pgliteDir}`,
      LOCAL_STORAGE_DIR: storageDir,
      AGENT_GATEWAY: "fake",
      DEMO_MODE: "true",
      EMBED_WORKER: "true",
      RUN_RESERVATION_NANO_USD: "4900000000",
      BETTER_AUTH_URL: baseURL,
      BETTER_AUTH_SECRET: "playwright-e2e-test-secret-at-least-32-chars",
    },
  },
});
