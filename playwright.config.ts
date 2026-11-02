import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  use: {
    baseURL: "http://127.0.0.1:3101",
    channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
    storageState: {
      cookies: [],
      origins: [
        {
          origin: "http://127.0.0.1:3101",
          localStorage: [
            { name: "wordgrove-interface-language-v1", value: "en" },
          ],
        },
      ],
    },
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run start -- --port 3101",
    url: "http://127.0.0.1:3101",
    reuseExistingServer: false,
    env: {
      WORDGROVE_DATA_DIR: resolve("test-artifacts", `e2e-${Date.now()}`),
      OPENAI_API_KEY: "",
      LANGFUSE_PUBLIC_KEY: "",
      LANGFUSE_SECRET_KEY: "",
      NEXT_TELEMETRY_DISABLED: "1",
      WORDGROVE_NEXT_DIST_DIR: process.env.WORDGROVE_NEXT_DIST_DIR || ".next",
    },
  },
  reporter: [["list"], ["html", { open: "never" }]],
});
