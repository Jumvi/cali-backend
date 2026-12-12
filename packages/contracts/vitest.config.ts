import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // Fichiers de constantes seulement (aucune logique à tester).
      exclude: ["src/**/*.test.ts", "src/index.ts", "src/errors.ts", "src/queues.ts"],
      thresholds: { lines: 90, functions: 90, branches: 90, statements: 90 },
    },
  },
});
