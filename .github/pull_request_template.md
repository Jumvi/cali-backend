## Objet

<!-- Quoi et pourquoi, en 2-3 lignes. Lien vers le ticket. -->

## Vérifications

- [ ] Cible : `develop` (ou promotion `develop` → `staging` → `prod`, fusionnée par « merge commit »)
- [ ] `pnpm check` passe en local
- [ ] Aucun secret, aucune donnée personnelle réelle dans le code ou les captures
- [ ] Nouvelle variable d'environnement ajoutée au schéma `config/env.ts` et à `.env.example`
- [ ] Toute exception ESLint est locale et justifiée (`-- raison`)
- [ ] Migration Prisma relue (pas de perte de données), seed à jour
- [ ] Nouvelle route : `@Public()` explicite ou `@Can(action)` + test de refus

## Notes de déploiement (migrations, variables, ordre)
