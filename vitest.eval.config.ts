import { defineConfig, mergeConfig } from "vitest/config"

import viteConfig from "./vite.config.ts"

export default defineConfig((env) =>
  mergeConfig(viteConfig(env), {
    test: {
      environment: "node",
      include: ["eval/**/*.eval.ts"],
      setupFiles: ["src/test/setup.ts"],
      fileParallelism: false,
      silent: false,
    },
  }),
)
