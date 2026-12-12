# CaliEnglish — API et worker

Back-end de la plateforme CaliEnglish (dossier technique : architecture §2, modèle de données §6-7, API §8).
Monorepo pnpm + Turborepo :

```
apps/api/            NestJS 12 (ESM) — API REST /api/v1, auth, règles métier
apps/worker/         NestJS sans HTTP — files BullMQ : SMS, purge quotidienne
packages/db/         Prisma 7 : schéma, migrations (contraintes SQL incluses), seed
packages/contracts/  Zod + types partagés : rôles, matrice des permissions §9, files, codes d'erreur
infra/compose/       docker compose de développement (PostgreSQL 17, Valkey 9, RustFS S3, Mailpit)
infra/docker/        Dockerfiles multi-étapes, non-root
```

## Démarrage local

Prérequis : Node 22.13+ (24 LTS recommandé), `corepack enable`, Docker, [gitleaks](https://github.com/gitleaks/gitleaks).

```bash
pnpm install                 # installe aussi les hooks Git
cp .env.example .env         # valeurs de développement uniquement
pnpm infra:up                # PostgreSQL :5433, Valkey :6379, S3 :9000, Mailpit :8025
pnpm db:migrate              # applique les migrations
pnpm db:seed                 # référentiel fictif (campus, programmes, niveaux, créneaux)
pnpm build && pnpm dev       # API http://localhost:4000/api/v1, worker
```

- Documentation OpenAPI : http://localhost:4000/api/docs (hors production uniquement)
- **Codes OTP en local** : le fournisseur SMS `console` copie chaque SMS dans Mailpit, http://localhost:8025
- Tout en conteneurs (comme la recette) : `cp .env.docker.example .env.docker` puis
  `docker compose -f infra/compose/docker-compose.yml --profile app up -d --build`

| Script            | Rôle                                                                  |
| ----------------- | --------------------------------------------------------------------- |
| `pnpm check`      | Tout ce que la CI vérifie (format, lint, types, tests, build)         |
| `pnpm test`       | Tests unitaires + couverture (seuils bloquants)                       |
| `pnpm test:int`   | Tests d'intégration sur `cali_test` (base recréée à chaque lancement) |
| `pnpm db:migrate` | Nouvelle migration (`--name …`) ou application en dev                 |
| `pnpm audit:deps` | Vulnérabilités hautes/critiques des dépendances de production         |

## Ce qui est en place (S1)

- **Auth étudiante par OTP SMS** : 6 chiffres (CSPRNG), haché + salé, 5 min, 5 essais, un seul code actif ;
  limitation de débit Valkey (1/min et 5/h par numéro, 20/h par IP) ; premier passage = création du compte.
- **Jetons** : accès JWT HS256 15 min ; refresh rotatif 30 jours en cookie `httpOnly`, `Secure`, `SameSite=Strict`,
  limité à `/api/v1/auth` ; seul un HMAC est stocké ; réutilisation d'un refresh = toute la famille révoquée.
- **Autorisation** : garde globale (tout est authentifié sauf `@Public()`), rôles relus en base à chaque requête,
  matrice §9 via `@Can(action)` avec portée campus ; un test par case de la matrice.
- **Erreurs** RFC 9457 (`application/problem+json`) avec codes métier stables (`packages/contracts/src/errors.ts`).
- **Journal d'audit** en ajout seul (trigger PostgreSQL qui refuse UPDATE, DELETE et TRUNCATE).
- **Base** : 29 tables, UUID v7, montants en centimes ; contrainte d'exclusion sur les périodes de prix.
- **Worker** : SMS (3 essais, délai exponentiel, statut en base), purge quotidienne OTP/refresh à 3 h (Kinshasa).

Reste pour le lot du 5 janvier : connexion staff (Argon2id + TOTP), catalog, classes, orders, payments (Makuta), enrollments, receipts.

## Branches

Toute modification, correctif urgent compris, suit le même parcours, par pull request :

```
branche de travail → develop → staging → prod
```

| Branche   | Rôle                  | Reçoit uniquement                           |
| --------- | --------------------- | ------------------------------------------- |
| `develop` | Développement         | Les branches de travail (`feat/…`, `fix/…`) |
| `staging` | Environnement de test | `develop`                                   |
| `prod`    | Production            | `staging`, une fois les tests validés       |

```bash
git switch develop && git pull && git switch -c feat/ma-fonction   # puis PR vers develop
gh pr create --base staging --head develop --fill                  # mise en test
gh pr create --base prod --head staging --fill                     # mise en production
```

- Promotions (`staging`, `prod`) : fusionner par **merge commit**, jamais « squash » ni « rebase », qui réécrivent les
  commits et font diverger les branches.
- Contrôlé par le hook `pre-push` et par `.github/workflows/parcours.yml`. `main` n'est plus utilisée.

## Règles bloquantes

Identiques au front, rejouées en CI (`.github/workflows/ci.yml`) :

| Moment       | Contrôles                                                                                                                    |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `pre-commit` | gitleaks → ESLint (`strictTypeChecked`, sécurité, 0 warning) + Prettier → typecheck                                          |
| `commit-msg` | Conventional Commits                                                                                                         |
| `pre-push`   | push direct sur `develop`, `staging`, `prod` refusé → tests unitaires → intégration (si infra lancée) → `pnpm audit` → build |
| CI           | + intégration PostgreSQL/Valkey, Semgrep, gitleaks (historique), build des images + Trivy (CVE critiques bloquantes)         |

Variables d'environnement : uniquement via `config/env.ts` (Zod) ; lire `process.env` ailleurs est une erreur de lint.
Les secrets de développement (`dev_only…`) sont refusés au démarrage en production.
