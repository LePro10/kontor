import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Workspace packages resolve to their TypeScript sources so tests run without a prior build.
const src = (pkg: string) => fileURLToPath(new URL(`./packages/${pkg}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@kontor/opc": src("opc"),
      "@kontor/core": src("core"),
      "@kontor/images": src("images"),
      "@kontor/pptx": src("pptx"),
      "@kontor/render": src("render"),
    },
  },
  test: { include: ["packages/*/test/**/*.test.ts"] },
});
