/**
 * vitest's settings for the unit tests (`npm test`): everything under `tests/` but the
 * end-to-end test, which needs a built extension and a browser.
 */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
