import { applyDecorators, Body, type INestApplication, SetMetadata } from "@nestjs/common";
import { ModulesContainer } from "@nestjs/core";
import {
  ApiBody,
  ApiOperation,
  ApiResponse,
  DocumentBuilder,
  type OpenAPIObject,
  SwaggerModule,
} from "@nestjs/swagger";
import type { ErrorCode } from "@cali/contracts";
import { z, type ZodType } from "zod";
import { IS_PUBLIC } from "../auth/decorators.js";
import { sessionCookieName } from "../auth/session-cookie.js";
import type { AppConfig } from "../config/config.module.js";
import { ZodPipe } from "./zod.pipe.js";

type ApiSchema = NonNullable<Extract<Parameters<typeof ApiBody>[0], { schema: unknown }>["schema"]>;

/** Schéma OpenAPI déduit du schéma Zod : la doc ne peut pas diverger de la validation. */
function toOpenApi(schema: ZodType, io: "input" | "output"): ApiSchema {
  const { $schema: _, ...json } = z.toJSONSchema(schema, { target: "openapi-3.0", io });
  return json as ApiSchema;
}

/** Corps de requête : validé par Zod ET décrit dans Swagger à partir du même schéma. */
export function ZodBody(schema: ZodType): ParameterDecorator {
  return (target, key, index) => {
    Body(new ZodPipe(schema))(target, key, index);
    if (key === undefined) return;
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    if (descriptor) ApiBody({ schema: toOpenApi(schema, "input") })(target, key, descriptor);
  };
}

const errorLabels = {
  400: "Requête invalide : `errors` détaille chaque champ",
  401: "Session absente, ou code, jeton ou identifiants refusés",
  403: "Action refusée, ou requête venant d'un site non autorisé",
  404: "Introuvable",
  409: "Conflit avec l'état actuel",
  429: "Trop de tentatives : réessayer après `retryAfter` secondes",
  503: "Service indisponible",
} as const;
type ErrorStatus = keyof typeof errorLabels;
type Errors = Partial<Record<ErrorStatus, ErrorCode[]>>;

function problemResponse(status: ErrorStatus, codes: ErrorCode[]) {
  const schema = z.object({
    type: z.string().meta({ example: `urn:caliEnglish:error:${(codes[0] ?? "").toLowerCase()}` }),
    title: z.string(),
    status: z.literal(status),
    code: z.enum(codes).meta({ description: "Code stable, à utiliser côté front" }),
    detail: z.string().meta({ description: "Message lisible, en français" }),
    instance: z.string(),
    ...(status === 400 && { errors: z.record(z.string(), z.array(z.string())) }),
    ...(status === 429 && { retryAfter: z.int() }),
  });
  return {
    description: `${errorLabels[status]}. Codes : ${codes.map((c) => `\`${c}\``).join(", ")}`,
    content: { "application/problem+json": { schema: toOpenApi(schema, "output") } },
  };
}

interface DocOptions {
  /** Par défaut : 200 avec une réponse, 204 sans. */
  status?: number;
  response?: ZodType;
  description?: string;
  /**
   * Codes d'erreur PROPRES à la route. Ajoutés automatiquement : 400 (corps ou paramètre),
   * 401 (session exigée), 403 (origine, requêtes qui modifient des données).
   */
  errors?: Errors;
}

const DOC_ERRORS = "cali:docErrors";

/**
 * Documentation obligatoire de chaque route. test/openapi.int.test.ts vérifie qu'elle existe,
 * test/zz-contract.int.test.ts que chaque réponse annoncée est réellement testée.
 */
export function Doc(summary: string, options: DocOptions = {}): MethodDecorator {
  const { response, description, errors = {} } = options;
  return applyDecorators(
    SetMetadata(DOC_ERRORS, errors),
    ApiOperation({ summary, ...(description !== undefined && { description }) }),
    ApiResponse({
      status: options.status ?? (response ? 200 : 204),
      description: response ? "Succès" : "Succès, sans contenu",
      ...(response && { schema: toOpenApi(response, "output") }),
    }),
  );
}

interface RouteInfo {
  isPublic: boolean;
  errors: Errors;
}

const operationId = (controller: string, method: string) => `${controller}_${method}`;

/** Métadonnées lues sur les contrôleurs : même source que la garde (@Public). */
function routeInfos(app: INestApplication): Map<string, RouteInfo> {
  const infos = new Map<string, RouteInfo>();
  for (const module of app.get(ModulesContainer).values()) {
    for (const { metatype } of module.controllers.values()) {
      if (typeof metatype !== "function") continue;
      const prototype = metatype.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(prototype)) {
        const handler = prototype[name];
        if (typeof handler !== "function") continue;
        infos.set(operationId(metatype.name, name), {
          isPublic: Boolean(
            Reflect.getMetadata(IS_PUBLIC, handler) ?? Reflect.getMetadata(IS_PUBLIC, metatype),
          ),
          errors: (Reflect.getMetadata(DOC_ERRORS, handler) as Errors | undefined) ?? {},
        });
      }
    }
  }
  return infos;
}

const INTRO = `
**Session.** Les routes de connexion posent un cookie \`httpOnly\` ; le navigateur le renvoie seul
(\`credentials: "include"\`). Aucun jeton n'est à stocker côté front.

**Créer un compte** : \`signup/code\` → \`signup/verify\` → \`signup/complete\`. L'identifiant CALI
est dans la réponse, et envoyé au contact.

**Se connecter** : \`login/password\`, ou \`login/code\` → \`login/code/verify\`. L'identifiant est
demandé à chaque fois. Personnel : \`login/password\` avec \`totp\`.

**Erreurs** : format RFC 9457 (\`application/problem+json\`). Se fier à \`code\`, stable, jamais au texte.

**En local**, les SMS et e-mails arrivent dans [Mailpit](http://localhost:8025).
`;

export function buildOpenApi(app: INestApplication, config: AppConfig): OpenAPIObject {
  const cookie = sessionCookieName(config);
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle("CaliEnglish API")
      .setDescription(INTRO)
      .setVersion("v1")
      .addTag("auth", "Création de compte, connexion, oublis")
      .addTag("me", "Compte connecté et enfants rattachés")
      .addTag("audit", "Journal des actions sensibles (direction, administrateurs)")
      .addTag("health", "Supervision")
      .addCookieAuth(cookie, { type: "apiKey", in: "cookie", name: cookie }, "session")
      .addSecurityRequirements("session")
      .build(),
    { operationIdFactory: operationId },
  );
  const infos = routeInfos(app);
  for (const path of Object.values(document.paths)) {
    for (const method of ["get", "post", "put", "patch", "delete"] as const) {
      const operation = path[method];
      const info = infos.get(operation?.operationId ?? "");
      if (!operation || !info) continue;
      if (info.isPublic) operation.security = [];

      const automatic: Errors = {
        ...((operation.requestBody ?? operation.parameters?.length) && {
          400: ["VALIDATION_FAILED"],
        }),
        ...(!info.isPublic && { 401: ["UNAUTHENTICATED"] }),
        ...(method !== "get" && { 403: ["FORBIDDEN"] }),
      };
      for (const status of [400, 401, 403, 404, 409, 429, 503] as const) {
        const codes = [...new Set([...(automatic[status] ?? []), ...(info.errors[status] ?? [])])];
        if (codes.length) operation.responses[status] = problemResponse(status, codes);
      }
    }
  }
  return document;
}
