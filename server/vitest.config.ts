import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    setupFiles: ["./test/realGit.ts"],
    // Many tests start git and PowerShell. On Windows, one worker per core on a many-core machine slows them all past
    // their time limit, so no more than 8 run side by side there.
    ...(process.platform === "win32" ? { maxWorkers: Math.min(8, availableParallelism()) } : {}),
  },
});
