import { defineConfig, mergeConfig } from "vitest/config"

import viteConfig from "./vite.config.ts"

// A `copilot:<model>` target runs the Mac app's turn path, which only the
// desktop build switches on (src/lib/platform.ts reads the mode). Vitest keeps
// its own mode, so the eval sets the variable import.meta.env.MODE reads.
const desktop = /(^|,)\s*copilot:/.test(process.env.EVAL_TARGETS ?? "")

export default defineConfig((env) =>
  mergeConfig(viteConfig(env), {
    test: {
      environment: "node",
      include: ["eval/**/*.eval.ts"],
      setupFiles: ["src/test/setup.ts"],
      env: desktop ? { MODE: "desktop" } : {},
      fileParallelism: false,
      silent: false,
    },
  }),
)
