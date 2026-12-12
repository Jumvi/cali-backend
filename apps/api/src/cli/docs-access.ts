/**
 * Accès des développeurs à la documentation de l'API (/api/docs) :
 *   pnpm docs:access grant --email a@b.cd --name "Grâce Mbala"
 *   pnpm docs:access revoke --email a@b.cd
 *   pnpm docs:access list
 */
import { parseArgs } from "node:util";
import { emailAddress, personName } from "@cali/contracts";
import { createPrismaClient } from "@cali/db";
import { z } from "zod";
import { loadEnv } from "../config/env.js";
import { grantDocsAccess, revokeDocsAccess } from "../docs/docs-access.js";

const commandSchema = z.discriminatedUnion("command", [
  z.strictObject({ command: z.literal("grant"), email: emailAddress, name: personName }),
  z.strictObject({ command: z.literal("revoke"), email: emailAddress }),
  z.strictObject({ command: z.literal("list") }),
]);

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { email: { type: "string" }, name: { type: "string" } },
});
const parsed = commandSchema.safeParse({ command: positionals[0], ...values });

if (!parsed.success) {
  process.stderr.write(
    `${z.prettifyError(parsed.error)}\n\n` +
      `Usage : docs:access grant --email a@b.cd --name "Prénom Nom"\n` +
      `        docs:access revoke --email a@b.cd\n` +
      `        docs:access list\n`,
  );
  process.exitCode = 1;
} else {
  const input = parsed.data;
  const env = loadEnv();
  const prisma = createPrismaClient(env.DATABASE_URL);
  try {
    if (input.command === "grant") {
      const key = await grantDocsAccess(prisma, env.SESSION_PEPPER, input);
      process.stdout.write(
        `Accès ouvert pour ${input.name}. Toute clé précédente est annulée.\n` +
          `Utilisateur  : ${input.email}\n` +
          `Mot de passe : ${key}\n` +
          `Affiché une seule fois : à transmettre par un canal privé.\n`,
      );
    } else if (input.command === "revoke") {
      if (await revokeDocsAccess(prisma, input.email)) {
        process.stdout.write(`Accès retiré : ${input.email}\n`);
      } else {
        process.stderr.write(`Aucun accès actif pour ${input.email}\n`);
        process.exitCode = 1;
      }
    } else {
      const accesses = await prisma.docsAccess.findMany({ orderBy: { email: "asc" } });
      for (const { email, name, revokedAt } of accesses) {
        const state = revokedAt ? `retiré le ${revokedAt.toISOString().slice(0, 10)}` : "actif";
        process.stdout.write(`${email}\t${name}\t${state}\n`);
      }
      if (accesses.length === 0) process.stdout.write("Aucun accès.\n");
    }
  } finally {
    await prisma.$disconnect();
  }
}
