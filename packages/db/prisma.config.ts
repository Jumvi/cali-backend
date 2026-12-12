import { defineConfig } from "prisma/config";

/**
 * Configuration du CLI Prisma (migrations, seed). L'URL vient de l'environnement :
 * `.env` à la racine du dépôt en local (chargé par `node --env-file`), secrets en CI.
 */
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: process.env.DATABASE_URL ?? "",
  },
});
