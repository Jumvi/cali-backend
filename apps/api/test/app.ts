import { appendFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import type { INestApplication } from "@nestjs/common";
import type { Contact, NotificationTemplate } from "@cali/contracts";
import { Test } from "@nestjs/testing";
import type { NextFunction, Request, Response } from "express";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/bootstrap.js";
import { NotificationsService } from "../src/notifications/notifications.service.js";
import { type Observed, RECORD_FILE } from "./record-file.js";

interface SentMessage {
  contact: Contact;
  template: NotificationTemplate;
  data: Record<string, string>;
}

/** Messages « envoyés », capturés à la place des vrais SMS et e-mails. */
export const sent: SentMessage[] = [];

/** Dernier message reçu par un contact (téléphone ou e-mail), ou `undefined`. */
export function lastMessage(to: string, template?: NotificationTemplate): SentMessage | undefined {
  return sent.findLast(
    (m) =>
      ("phone" in m.contact ? m.contact.phone : m.contact.email) === to &&
      (template === undefined || m.template === template),
  );
}

/** Note chaque réponse HTTP : route Nest, statut et code d'erreur. */
function recordResponses(req: Request, res: Response, next: NextFunction): void {
  let code: string | null = null;
  const json = res.json.bind(res);
  res.json = (body: { code?: string } | null) => {
    if (res.statusCode >= 400) code = body?.code ?? null;
    return json(body);
  };
  res.on("finish", () => {
    const path = (req.route as { path?: unknown } | undefined)?.path;
    if (typeof path !== "string") return; // aucune route : 404 générique
    if (!path.startsWith("/api/v1")) return; // pages de Swagger, hors contrat de l'API
    const route = `${req.method} ${path.replace(/:(\w+)/g, "{$1}")}`;
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- chemin constant (record-file.ts)
    appendFileSync(
      RECORD_FILE,
      `${JSON.stringify({ route, status: res.statusCode, code } satisfies Observed)}\n`,
    );
  });
  next();
}

/** `realNotifications` : garde la vraie file BullMQ au lieu de capturer les messages. */
export async function createTestApp(
  options: { realNotifications?: boolean } = {},
): Promise<INestApplication> {
  loadLocalEnv();
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.CORS_ORIGINS = "http://localhost:3000";
  // Base Valkey n° 1 : un worker de dev lancé à côté (base 0) ne prend pas les tâches des tests.
  const redisUrl = new URL(process.env.REDIS_URL ?? "");
  redisUrl.pathname = "/1";
  process.env.REDIS_URL = redisUrl.toString();
  // Toutes les requêtes de test viennent de la même IP ; la limite a son propre test.
  process.env.LOGIN_MAX_PER_MIN_IP = "50";

  const builder = Test.createTestingModule({ imports: [AppModule] });
  if (!options.realNotifications) {
    builder.overrideProvider(NotificationsService).useValue({
      send: (...message: Parameters<typeof capture>) => {
        capture(...message);
        return Promise.resolve();
      },
      sendDetached: capture,
    });
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  app.use(recordResponses);
  configureApp(app);
  await app.init();
  return app;
}

function capture(
  contact: Contact,
  template: NotificationTemplate,
  data: Record<string, string>,
): void {
  sent.push({ contact, template, data });
}

/** .env local s'il existe (en CI, les variables viennent du workflow). */
function loadLocalEnv(): void {
  const file = resolve(import.meta.dirname, "../../../.env");
  if (existsSync(file)) process.loadEnvFile(file);
}
