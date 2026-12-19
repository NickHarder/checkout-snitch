/**
 * vitest's settings for the end-to-end test alone (`npm run e2e`): the built extension in Chromium,
 * one saved page at a time, with the time a browser needs to start.
 */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.e2e.ts"],
    environment: "node",
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
