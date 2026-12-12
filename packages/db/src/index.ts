import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";

export * from "./generated/prisma/client.js";

/** Client Prisma branché sur PostgreSQL via le pilote `pg` (Prisma 7 : adaptateur obligatoire). */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
}

/** Numéro étudiant CE-AAAA-00001 à partir de la valeur de `student_no_seq`. */
export function formatStudentNo(year: number, sequence: bigint | number): string {
  return `CE-${year}-${String(sequence).padStart(5, "0")}`;
}
