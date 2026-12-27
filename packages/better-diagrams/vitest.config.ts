import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    // Component tests opt into jsdom with a `@vitest-environment` docblock.
    // (`environmentMatchGlobs` is deprecated in Vitest 3.)
    environment: "node",
    setupFiles: ["src/test-setup.ts"],
    // Mounting the studio in jsdom takes seconds on a CI runner (4 of the default 5 under
    // React 19), and a slow runner went past it. A test of speed sets a limit of its own.
    testTimeout: 15_000,
  },
});
