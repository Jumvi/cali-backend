# Politique de sécurité

## Signaler une vulnérabilité

Ne pas ouvrir d'issue publique. Utiliser **Security → Report a vulnerability** sur ce dépôt
(signalement privé GitHub), ou écrire à l'équipe technique CALI. Réponse sous 72 heures ouvrées.

## Règles appliquées dans ce dépôt

| Contrôle                                                  | Où                                  | Bloquant |
| --------------------------------------------------------- | ----------------------------------- | -------- |
| Secrets (gitleaks)                                        | pre-commit, CI (historique complet) | Oui      |
| ESLint durci (sécurité, a11y, TypeScript typé), 0 warning | pre-commit, CI                      | Oui      |
| TypeScript strict                                         | pre-commit, CI                      | Oui      |
| Conventional Commits                                      | commit-msg, CI                      | Oui      |
| Tests + couverture minimale                               | pre-push, CI                        | Oui      |
| `pnpm audit` (high/critical, prod)                        | pre-push, CI                        | Oui      |
| Build de production                                       | pre-push, CI                        | Oui      |
| Semgrep (SAST), CodeQL                                    | CI                                  | Oui      |
| Revue des nouvelles dépendances                           | CI (PR)                             | Oui      |
| Push direct sur `develop`, `staging`, `prod`              | pre-push                            | Oui      |
| Parcours `develop` → `staging` → `prod`                   | CI (PR)                             | Oui      |

Aucune règle de droits n'est appliquée par le navigateur : l'API revérifie chaque appel.
Secrets : variables chiffrées GitHub et fichier `.env` en 600 sur le serveur, jamais dans le dépôt.
