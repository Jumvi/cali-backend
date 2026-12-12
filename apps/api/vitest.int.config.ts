import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

/** Tests d'intégration : vraie base PostgreSQL (cali_test) et vrai Valkey. */
export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    include: ["test/**/*.int.test.ts"],
    globalSetup: ["test/global-setup.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // Fichiers purs mesurés par les tests unitaires (vitest.config.ts).
      exclude: [
        "**/*.test.ts",
        "src/main.ts",
        "src/config/env.ts",
        "src/common/app-error.ts",
        "src/common/problem.filter.ts",
        "src/common/zod.pipe.ts",
      ],
      thresholds: { lines: 80, functions: 75, branches: 70, statements: 80 },
    },
    hookTimeout: 60_000,
  },
});
