# syntax=docker/dockerfile:1.7
# Image de production de @cali/api : multi-étapes, utilisateur non-root, sans outils de build.

FROM node:26.14.0-alpine3.25 AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1 CI=1
RUN corepack enable
WORKDIR /repo

# 1. Dépendances (couche mise en cache tant que le lockfile ne change pas)
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm fetch --frozen-lockfile

# 2. Build de l'application et de ses packages internes
FROM deps AS build
COPY tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --offline --filter "@cali/api..."
RUN pnpm --filter "@cali/api..." build
# Dossier autonome : dist + dépendances de production uniquement.
# Pas de --legacy : il ignore le lockfile et pourrait livrer des versions non auditées.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm deploy --filter "@cali/api" --prod --offline --config.inject-workspace-packages=true /out

# 3. Image finale minimale
FROM node:26.14.0-alpine3.25 AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/v1/health >/dev/null || exit 1
CMD ["node", "dist/main.js"]
