import { defineConfig, mergeConfig } from "vitest/config"

import viteConfig from "./vite.config.ts"

export default defineConfig((env) =>
  mergeConfig(viteConfig(env), {
    test: {
      environment: "node",
      include: ["src/**/*.test.ts", "desktop/src/**/*.test.ts"],
      setupFiles: ["src/test/setup.ts"],
      // utils.test.ts reads the theme's token names from the stylesheet.
      css: { include: [/index\.css/] },
    },
  }),
)
