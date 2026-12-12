// @ts-check
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import security from "eslint-plugin-security";
import globals from "globals";
import tseslint from "typescript-eslint";

/**
 * Règles qualité / sécurité BLOQUANTES (--max-warnings=0, pre-commit et CI).
 * Exception = locale et justifiée : // eslint-disable-next-line <règle> -- <raison>
 */
export default defineConfig([
  globalIgnores(["**/dist/**", "**/coverage/**", "**/generated/**", "**/node_modules/**"]),
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  security.configs.recommended,
  {
    languageOptions: {
      globals: globals.node,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    linterOptions: {
      reportUnusedDisableDirectives: "error",
      reportUnusedInlineConfigs: "error",
    },
    rules: {
      eqeqeq: ["error", "always"],
      "no-console": "error", // journalisation via le logger (pino), jamais console
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "prefer-const": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      // Les classes de module NestJS sont vides par construction.
      "@typescript-eslint/no-extraneous-class": ["error", { allowWithDecorator: true }],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      // Variables d'environnement : uniquement via le module de configuration validé (Zod).
      "no-restricted-properties": [
        "error",
        {
          object: "process",
          property: "env",
          message: "Lire la configuration via AppConfig (validée par Zod).",
        },
      ],
      "security/detect-object-injection": "off",
    },
  },
  {
    files: ["**/config/env.ts", "**/prisma.config.ts", "**/vitest.config.ts", "**/test/**"],
    rules: { "no-restricted-properties": "off" },
  },
  {
    files: ["**/*.test.ts", "**/test/**"],
    rules: {
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/unbound-method": "off",
    },
  },
  {
    // Script de seed (CLI) : lit DATABASE_URL et écrit un résumé sur la console.
    files: ["**/prisma/seed.ts"],
    rules: { "no-restricted-properties": "off", "no-console": ["error", { allow: ["info"] }] },
  },
  { files: ["**/*.mjs"], ...tseslint.configs.disableTypeChecked },
]);
