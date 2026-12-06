import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@repopilot/analyzer": fileURLToPath(
        new URL("./packages/analyzer/src/index.ts", import.meta.url)
      ),
      "@repopilot/generator": fileURLToPath(
        new URL("./packages/generator/src/index.ts", import.meta.url)
      ),
      "@repopilot/instruction-linter": fileURLToPath(
        new URL("./packages/instruction-linter/src/index.ts", import.meta.url)
      ),
      "@repopilot/policy": fileURLToPath(
        new URL("./packages/policy/src/index.ts", import.meta.url)
      ),
      "@repopilot/shared": fileURLToPath(
        new URL("./packages/shared/src/index.ts", import.meta.url)
      ),
      "@repopilot/validator": fileURLToPath(
        new URL("./packages/validator/src/index.ts", import.meta.url)
      ),
      "@repopilot/workflow": fileURLToPath(
        new URL("./packages/workflow/src/index.ts", import.meta.url)
      )
    }
  },
  test: {
    include: ["packages/**/*.test.ts", "apps/**/*.test.ts"],
    globals: false,
    environment: "node"
  }
});
