import { PrismaPg } from "@prisma/adapter-pg";
import { type Prisma, PrismaClient } from "./generated/prisma/client.js";

export * from "./generated/prisma/client.js";

/** Client Prisma branché sur PostgreSQL via le pilote `pg` (Prisma 7 : adaptateur obligatoire). */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
}

/** Identifiant CALI : CE27-00042 (année sur 2 chiffres, numéro sur 5 au moins). */
export function formatCaliId(year: number, sequence: number): string {
  return `CE${String(year % 100).padStart(2, "0")}-${String(sequence).padStart(5, "0")}`;
}

/**
 * Attribue le prochain identifiant CALI de l'année (heure de Kinshasa). À appeler DANS la
 * transaction qui crée le compte ou l'étudiant : un échec ne consomme pas de numéro.
 */
export async function nextCaliId(tx: Prisma.TransactionClient, now = new Date()): Promise<string> {
  const year = Number(
    new Intl.DateTimeFormat("en", { timeZone: "Africa/Kinshasa", year: "numeric" }).format(now),
  );
  const key = `cali_id:${year}`;
  // INSERT … ON CONFLICT DO UPDATE : atomique, même avec des inscriptions simultanées.
  const { value } = await tx.counter.upsert({
    where: { key },
    create: { key, value: 1 },
    update: { value: { increment: 1 } },
  });
  return formatCaliId(year, value);
}
