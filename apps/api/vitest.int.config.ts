import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";

/** Ordre alphabétique : zz-contract lit ce que tous les autres fichiers ont observé. */
class AlphabeticalSequencer extends BaseSequencer {
  override sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    return Promise.resolve(files.toSorted((a, b) => a.moduleId.localeCompare(b.moduleId)));
  }
}

/** Tests d'intégration : vraie base PostgreSQL (cali_test) et vrai Valkey. */
export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    include: ["test/**/*.int.test.ts"],
    globalSetup: ["test/global-setup.ts"],
    fileParallelism: false,
    sequence: { sequencer: AlphabeticalSequencer },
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
        "src/auth/totp.ts",
        "src/cli/create-staff.ts",
        "src/cli/docs-access.ts",
      ],
      thresholds: { lines: 80, functions: 75, branches: 70, statements: 80 },
    },
    hookTimeout: 60_000,
  },
});
