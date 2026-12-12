import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";

import { RECORD_FILE } from "./record-file.js";

/** Recrée le schéma de la base de test à partir des migrations (jamais la base de dev). */
export default function setup(): void {
  loadLocalEnv();
  const url = process.env.TEST_DATABASE_URL;
  if (!url || !/\/cali_test(\?|$)/.test(url)) {
    throw new Error(
      "TEST_DATABASE_URL doit viser la base cali_test (protection de la base de dev).",
    );
  }
  rmSync(RECORD_FILE, { force: true });
  execFileSync("pnpm", ["exec", "prisma", "migrate", "reset", "--force"], {
    cwd: resolve(import.meta.dirname, "../../../packages/db"),
    env: {
      ...process.env,
      DATABASE_URL: url,
      PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION: "base de test cali_test",
    },
    stdio: "inherit",
  });
}

/** .env local s'il existe (en CI, les variables viennent du workflow). */
function loadLocalEnv(): void {
  const file = resolve(import.meta.dirname, "../../../.env");
  if (existsSync(file)) process.loadEnvFile(file);
}
