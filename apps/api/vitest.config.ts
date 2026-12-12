import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// SWC : Vitest (esbuild) n'émet pas les métadonnées de décorateurs dont NestJS a besoin.
export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      // Code pur ; le reste (services, gardes, contrôleurs) est mesuré par les tests d'intégration.
      include: [
        "src/config/env.ts",
        "src/common/app-error.ts",
        "src/common/problem.filter.ts",
        "src/common/zod.pipe.ts",
        "src/auth/totp.ts",
      ],
      thresholds: { lines: 90, functions: 90, branches: 85, statements: 90 },
    },
  },
});
