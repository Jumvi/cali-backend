import type { INestApplication } from "@nestjs/common";
import { SwaggerModule } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import type { Express } from "express";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import { buildOpenApi } from "./common/openapi.js";
import { APP_CONFIG, type AppConfig } from "./config/config.module.js";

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

  // Documentation OpenAPI : hors production uniquement (dossier §8).
  if (config.NODE_ENV !== "production") {
    SwaggerModule.setup("api/docs", app, buildOpenApi(app, config));
  }
  return config;
}
