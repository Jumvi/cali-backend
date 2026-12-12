/**
 * Crée un compte du personnel (le premier admin, en attendant l'écran de gestion) :
 *   pnpm staff:create --email a@b.cd --first-name Grâce --last-name Mbala --role ADMIN
 * Le mot de passe est demandé sans écho, jamais passé en argument (historique du shell).
 */
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";
import { createPrismaClient } from "@cali/db";
import { z } from "zod";
import { loadEnv } from "../config/env.js";
import { createStaffAccount, staffAccountSchema } from "./staff-account.js";

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    "first-name": { type: "string" },
    "last-name": { type: "string" },
    role: { type: "string" },
    campus: { type: "string" },
  },
});

async function askPassword(): Promise<string> {
  process.stderr.write("Mot de passe (10 caractères minimum) : ");
  const silent = new Writable({
    write: (_chunk, _encoding, done) => {
      done();
    },
  });
  const rl = createInterface({
    input: process.stdin,
    output: silent,
    terminal: process.stdin.isTTY,
  });
  const password = await rl.question("");
  rl.close();
  process.stderr.write("\n");
  return password;
}

const env = loadEnv();
const parsed = staffAccountSchema.safeParse({
  email: values.email,
  firstName: values["first-name"],
  lastName: values["last-name"],
  role: values.role,
  ...(values.campus !== undefined && { campus: values.campus }),
  password: await askPassword(),
});

if (!parsed.success) {
  process.stderr.write(`${z.prettifyError(parsed.error)}\n`);
  process.exitCode = 1;
} else {
  const prisma = createPrismaClient(env.DATABASE_URL);
  try {
    const account = await createStaffAccount(prisma, env.TOTP_ENC_KEY, parsed.data);
    process.stdout.write(
      `Identifiant : ${account.identifier}\n` +
        `À ajouter dans l'application d'authentification (affiché une seule fois) :\n` +
        `${account.totpUri}\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
}
