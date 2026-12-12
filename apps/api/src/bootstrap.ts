import type { PrismaClient } from "@cali/db";
import type { INestApplication } from "@nestjs/common";
import { SwaggerModule } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import type { Express } from "express";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import { buildOpenApi } from "./common/openapi.js";
import { APP_CONFIG, type AppConfig } from "./config/config.module.js";
import { DOCS_PATHS, docsAccessGuard } from "./docs/docs-access.js";
import { PRISMA } from "./prisma/prisma.module.js";

/** Réglages HTTP communs à main.ts et aux tests d'intégration. */
export function configureApp(app: INestApplication): AppConfig {
  const config = app.get<AppConfig>(APP_CONFIG);
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix("api/v1");
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: config.CORS_ORIGINS, credentials: true });
  // Derrière Caddy (un saut) : req.ip = vraie adresse du client pour la limitation de débit.
  if (config.NODE_ENV === "production")
    (app.getHttpAdapter().getInstance() as Express).set("trust proxy", 1);
  app.enableShutdownHooks();

  // Documentation OpenAPI : hors production par défaut (dossier §8), toujours sur accès nominatif.
  // La garde se monte AVANT Swagger : elle couvre la page, ses fichiers et les exports JSON/YAML.
  if (config.API_DOCS_ENABLED ?? config.NODE_ENV !== "production") {
    app.use(DOCS_PATHS, docsAccessGuard(app.get<PrismaClient>(PRISMA), config.SESSION_PEPPER));
    SwaggerModule.setup("api/docs", app, buildOpenApi(app, config));
  }
  return config;
}
