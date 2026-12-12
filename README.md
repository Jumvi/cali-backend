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

- **Documentation développeurs** (Swagger) : http://localhost:4000/api/docs, sur accès nominatif, [voir plus bas](#documentation-développeurs)
- **Intégration du front** : [docs/integration-front.md](docs/integration-front.md), consignes pour l'agent de code du site
- **Swagger toujours à jour** : chaque route porte `@Doc(...)` et ses corps `@ZodBody(schéma)` ; champs, exemples et
  codes d'erreur sont déduits du code. Les tests échouent si une route n'est pas décrite.
- **Premier compte du personnel** :
  `pnpm staff:create --email a@b.cd --first-name Grâce --last-name Mbala --role ADMIN` (mot de passe demandé, URI TOTP affichée une fois)
- **Codes OTP en local** : le fournisseur SMS `console` copie chaque SMS dans Mailpit, http://localhost:8025
- Tout en conteneurs (comme la recette) : `cp .env.docker.example .env.docker` puis
  `docker compose -f infra/compose/docker-compose.yml --profile app up -d --build`

| Script            | Rôle                                                                    |
| ----------------- | ----------------------------------------------------------------------- |
| `pnpm check`      | Tout ce que la CI vérifie (format, lint, types, tests, build)           |
| `pnpm test`       | Tests unitaires + couverture (seuils bloquants)                         |
| `pnpm test:int`   | Tests de bout en bout sur `cali_test` (base recréée à chaque lancement) |
| `pnpm db:migrate` | Nouvelle migration (`--name …`) ou application en dev                   |
| `pnpm audit:deps` | Vulnérabilités hautes/critiques des dépendances de production           |

## Documentation développeurs

`/api/docs` (page), `/api/docs-json` et `/api/docs-yaml` sont réservés aux développeurs de l'équipe, en local compris.
Chacun a sa propre clé ; le navigateur demande l'e-mail (utilisateur) et la clé (mot de passe).

```bash
pnpm docs:access grant --email a@b.cd --name "Grâce Mbala"   # affiche la clé, une seule fois
pnpm docs:access revoke --email a@b.cd                       # retrait immédiat
pnpm docs:access list                                        # qui a accès
```

- Clé perdue : relancer `grant`, l'ancienne est annulée. Ouvertures et retraits sont dans le journal d'audit.
- Cet accès ne donne **aucun droit sur l'API** : les routes protégées demandent toujours une session.
- Sur un serveur : `docker compose exec api node dist/cli/docs-access.js grant …` (mêmes arguments).
- En production, la documentation est coupée par défaut ; `API_DOCS_ENABLED=true` l'ouvre, toujours sur accès nominatif.
- Changer `SESSION_PEPPER` annule toutes les clés. Quand quelqu'un quitte l'équipe, retirer aussi ses accès GitHub et serveur.
- Export en ligne de commande : `curl -u a@b.cd http://localhost:4000/api/docs-json` (la clé est demandée).

## Tests de bout en bout

`pnpm test:int` demande l'infrastructure (`pnpm infra:up`) : vraie base, vrai Valkey (base n° 1), vrai Mailpit.

| Fichier (`apps/api/test/`)   | Ce qu'il garantit                                                                            |
| ---------------------------- | -------------------------------------------------------------------------------------------- |
| `auth.int.test.ts`           | Parcours et règles : inscription, connexion, sessions, oublis, enfants, limites              |
| `delivery.int.test.ts`       | Chaîne réelle sans simulation : API → file → worker → SMTP → lecture du code dans Mailpit    |
| `guards.int.test.ts`         | Sur **toutes** les routes, lues dans Swagger : session, origine étrangère, entrées invalides |
| `docs-access.int.test.ts`    | Documentation fermée sans accès, retrait immédiat                                            |
| `db-constraints.int.test.ts` | Contraintes SQL                                                                              |
| `openapi.int.test.ts`        | Chaque route est décrite dans Swagger                                                        |
| `zz-contract.int.test.ts`    | Chaque réponse et code d'erreur de Swagger est déclenché par un test, et inversement         |

Une nouvelle route sans test, ou un code d'erreur non documenté, fait donc échouer la CI.

## Ce qui est en place (S1)

- **Création de compte** par téléphone ou e-mail : code à 6 chiffres (haché + salé, 5 min, 5 essais), puis prénom et nom ;
  mot de passe facultatif. Un compte parent ajoute ses enfants, qui n'ont pas de compte propre.
- **Identifiant CALI** `CE27-00042`, attribué à la création et demandé à **chaque connexion**, avec un code ou un mot de
  passe (Argon2id). Personnel : mot de passe **et** TOTP, jamais de code par SMS.
- **Sessions** en cookie `httpOnly` (`SameSite=Lax`, contrôle de `Origin`) : 30 jours glissants, 12 h pour le personnel.
  Stockées en base (HMAC seul) avec un cache Valkey d'une minute ; une révocation vaut dès la requête suivante.
  **Suspendre un compte ou changer un rôle** : toujours appeler `SessionService.revokeAll` ou `refreshRoles` ensuite.
- **Limites** (Valkey) : 1 code/min et 5/h par contact, 20/h par IP ; 5 connexions/min par IP (`LOGIN_MAX_PER_MIN_IP`),
  10 essais/10 min par identifiant.
- **Autorisation** : garde globale (tout est authentifié sauf `@Public()`), matrice §9 via `@Can(action)` avec portée campus ; un test par case de la matrice ;
  propriété des données (soi-même, ses enfants) via `OwnershipService`.
- **Erreurs** RFC 9457 (`application/problem+json`) avec codes métier stables (`packages/contracts/src/errors.ts`).
- **Journal d'audit** en ajout seul (trigger PostgreSQL qui refuse UPDATE, DELETE et TRUNCATE).
- **Base** : 35 tables, UUID v7, montants en centimes ; contrainte d'exclusion sur les périodes de prix ;
  historique des statuts de commande en ajout seul.
- **Worker** : SMS et e-mails (3 essais, délai exponentiel, statut en base), purge quotidienne OTP/sessions à 3 h (Kinshasa).

Reste pour le lot du 5 janvier : catalog, classes, orders, payments (Makuta), enrollments, receipts.

## Règles bloquantes

Identiques au front, rejouées en CI (`.github/workflows/ci.yml`) :

| Moment       | Contrôles                                                                                                            |
| ------------ | -------------------------------------------------------------------------------------------------------------------- |
| `pre-commit` | gitleaks → ESLint (`strictTypeChecked`, sécurité, 0 warning) + Prettier → typecheck                                  |
| `commit-msg` | Conventional Commits                                                                                                 |
| `pre-push`   | push sur `main` refusé → tests unitaires → intégration (si infra lancée) → `pnpm audit` → build                      |
| CI           | + intégration PostgreSQL/Valkey, Semgrep, gitleaks (historique), build des images + Trivy (CVE critiques bloquantes) |

Variables d'environnement : uniquement via `config/env.ts` (Zod) ; lire `process.env` ailleurs est une erreur de lint.
Les secrets de développement (`dev_only…`) sont refusés au démarrage en production.
