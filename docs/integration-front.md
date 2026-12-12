# Brancher le site CALI (Next.js) sur l'API : consignes pour l'agent de code

Tu travailles dans le dépôt du site (`calicongo`, branche `develop`). Ta tâche : remplacer l'authentification en
maquette par l'API réelle. Ce document suffit pour le faire, sans accès au code du back-end.

État décrit : API au 12 décembre 2026, site au commit `e1987fa`.

**En cas de contradiction, dans l'ordre :** Swagger (`http://localhost:4000/api/docs`, JSON sur `/api/docs-json`),
puis ce document, puis `docs/api/auth.md` du site. Ce dernier décrit un contrat **que l'API n'implémente pas** :
`/auth/otp/send`, `/auth/otp/verify` et `/auth/register` n'existent pas. Définir `API_URL` ne suffit donc pas.

Swagger demande un accès nominatif (e-mail et clé), ouvert par l'équipe back-end. Sans accès, demande-le à la personne
qui te pilote ; n'écris jamais la clé dans le dépôt.

## 1. Règles

1. N'appelle que les routes de la section 4. Si une route manque, garde la maquette et signale-le.
2. L'API est appelée **par le serveur Next.js uniquement** (server actions, composants serveur), comme aujourd'hui.
   Jamais depuis un composant client.
3. Décide d'après le champ `code` des erreurs, jamais d'après `detail` ni le seul statut HTTP.
4. N'envoie **aucun champ en trop** : les corps sont stricts, une clé inconnue donne `400`.
5. Le jeton de session ne va ni dans le navigateur en clair, ni dans les journaux, ni dans une URL.
6. Ne tranche pas les questions de la section 8 : demande à la personne qui te pilote.
7. Respecte les règles du dépôt : textes dans `messages/fr.json` **et** `en.json`, variables via `@/env`, `pnpm check` vert.

## 2. Ce qui change par rapport au contrat du site

| Sujet                 | Contrat actuel du site                          | API réelle                                                                                    |
| --------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| **Connexion**         | Téléphone ou e-mail                             | **Identifiant CALI** (`CE27-00042`), puis code **ou** mot de passe                            |
| Compte inconnu        | `404 account_not_found`                         | `204`, comme pour un compte connu : l'API ne révèle rien                                      |
| Suivi du code         | `requestId`                                     | Pas de `requestId` : renvoyer le contact (inscription) ou l'identifiant (connexion) + le code |
| Durée du code         | 10 min                                          | **5 min**, 5 essais                                                                           |
| Renvoi du code        | 45 s                                            | **60 s** (avant : `429`)                                                                      |
| Contact déjà inscrit  | Ouvre la session                                | `status: "existing"` + identifiant ; **aucune session**                                       |
| Création du compte    | Prénom, nom, post-nom, naissance, commune       | Prénom et nom ; le reste se complète ensuite par `PATCH /me/students/{id}`                    |
| Jeton d'inscription   | `Authorization: Bearer`                         | Champ `signupToken` du corps                                                                  |
| Profil                | `role` : `apprenant`, `formateur`, `entreprise` | `accountType` : `student` ou `parent` (voir 8.1)                                              |
| Session               | `accessToken` dans le corps, envoyé en Bearer   | Cookie `Set-Cookie`, renvoyé dans l'en-tête `Cookie`                                          |
| `user.role`, `status` | Dans la réponse de connexion                    | Absents : lire `GET /me` ; pas de statut `en_attente`                                         |
| Erreurs               | `{ "error": "invalid_code" }`, 404, 410, 422    | `{ "code": "OTP_INVALID", … }`, 400, 401, 403, 404, 409, 429                                  |
| `remember`            | Envoyé à l'API                                  | N'existe pas dans l'API : à gérer sur le cookie du site                                       |
| `Accept-Language`     | Langue du message                               | Ignoré : SMS et e-mails en français seulement                                                 |

## 3. Appeler l'API

### Adresse

`API_URL` contient le préfixe complet : `http://localhost:4000/api/v1` en local. L'adresse de production n'est pas
encore fixée ; son chemin sera `/api/v1` (et non `/v1` comme dans `.env.example`).

### Session

`signup/complete`, `login/code/verify` et `login/password` répondent avec :

```http
Set-Cookie: cali_session=<jeton>; Path=/; Expires=…; HttpOnly; SameSite=Lax
```

En production, le cookie s'appelle `__Host-cali_session`. Garde la paire `nom=valeur` telle quelle et renvoie-la
dans l'en-tête `Cookie` : le code n'a alors pas à connaître le nom.

```ts
/** « cali_session=… » à garder côté serveur et à renvoyer dans l'en-tête Cookie. */
export function apiSessionFrom(res: Response): string | null {
  for (const header of res.headers.getSetCookie()) {
    const pair = header.split(";")[0] ?? "";
    if (/^(?:__Host-)?cali_session=.+/.test(pair)) return pair;
  }
  return null;
}
```

Range cette paire dans le champ `token` du cookie signé du site (`createSessionToken`), à la place de l'`accessToken`.
Ne transmets pas le `Set-Cookie` de l'API au navigateur.

**Renomme le cookie du site**, aujourd'hui `cali_session` lui aussi (`src/lib/session.ts`), par exemple en
`cali_web_session`. Les cookies de `localhost` sont partagés entre les ports : se connecter dans Swagger (`:4000`)
écraserait la session du site (`:3000`).

La session dure 30 jours (12 h pour le personnel). Passe au cookie du site la durée jusqu'à `expiresAt`.

### Erreurs

Format RFC 9457, type `application/problem+json` :

```json
{
  "type": "urn:caliEnglish:error:rate_limited",
  "title": "RATE_LIMITED",
  "status": 429,
  "code": "RATE_LIMITED",
  "detail": "Trop de tentatives, réessayez plus tard.",
  "instance": "/api/v1/auth/signup/code",
  "retryAfter": 60
}
```

| `code`                | HTTP      | Sens                                                          | `AuthError` du site                                                 |
| --------------------- | --------- | ------------------------------------------------------------- | ------------------------------------------------------------------- |
| `VALIDATION_FAILED`   | 400       | Corps invalide ; `errors` détaille les champs, parfois vide   | `phone` ou `email` à l'envoi du code d'inscription, sinon `invalid` |
| `OTP_INVALID`         | 401       | Code faux, il reste des essais                                | `code`                                                              |
| `OTP_EXPIRED`         | 401       | Code expiré, déjà utilisé, ou 5ᵉ essai raté                   | `expired`                                                           |
| `TOKEN_INVALID`       | 401       | `signupToken` ou lien e-mail expiré ou déjà utilisé           | `expired` (message propre pour les liens)                           |
| `CREDENTIALS_INVALID` | 401 / 403 | Identifiant ou mot de passe faux ; 403 sur `PUT /me/password` | **nouveau** : `credentials`                                         |
| `TOTP_REQUIRED`       | 401       | Compte du personnel : code de l'application demandé           | **nouveau** : `totp`                                                |
| `UNAUTHENTICATED`     | 401       | Session absente, expirée ou révoquée                          | Retour à la connexion (section 6)                                   |
| `FORBIDDEN`           | 403       | Compte désactivé ou action refusée                            | **nouveau** : `forbidden`                                           |
| `CONTACT_TAKEN`       | 409       | Contact pris entre-temps par un autre compte                  | **nouveau** : `contactTaken`                                        |
| `RATE_LIMITED`        | 429       | Trop de demandes ; attendre `retryAfter` secondes             | **nouveau** : `tooMany`, avec le délai                              |
| `NOT_FOUND`           | 404       | Fiche inexistante ou qui n'appartient pas au compte           | selon l'écran                                                       |
| `INTERNAL`, inconnu   | 5xx       | Panne                                                         | `unavailable`                                                       |

## 4. Routes disponibles

Chemins relatifs à `API_URL`. « Session » = en-tête `Cookie` obligatoire.

### Création de compte

| Route                        | Corps                                                           | Succès                                         |
| ---------------------------- | --------------------------------------------------------------- | ---------------------------------------------- |
| `POST /auth/signup/code`     | `{ phone }` **ou** `{ email }`                                  | `204`                                          |
| `POST /auth/signup/verify`   | le même contact + `{ code }`                                    | `200`, voir ci-dessous                         |
| `POST /auth/signup/complete` | `{ signupToken, firstName, lastName, password?, accountType? }` | `201 { identifier, expiresAt }` + `Set-Cookie` |

Réponses de `signup/verify` :

```json
{ "status": "verified", "signupToken": "…" }
```

```json
{ "status": "existing", "identifier": "CE27-00042" }
```

`signupToken` : 15 minutes, une seule utilisation. Une erreur `400` ne le consomme pas. `accountType` vaut
`student` par défaut.

### Connexion et déconnexion

| Route                          | Corps                             | Succès                                            |
| ------------------------------ | --------------------------------- | ------------------------------------------------- |
| `POST /auth/login/code`        | `{ identifier }`                  | `204` toujours, même si l'identifiant est inconnu |
| `POST /auth/login/code/verify` | `{ identifier, code }`            | `200 { identifier, expiresAt }` + `Set-Cookie`    |
| `POST /auth/login/password`    | `{ identifier, password, totp? }` | `200 { identifier, expiresAt }` + `Set-Cookie`    |
| `POST /auth/logout`            | aucun ; envoyer le `Cookie`       | `204`, même si la session a expiré                |
| `POST /auth/logout-all`        | aucun ; session                   | `204`, ferme tous les appareils                   |

Le code part par SMS si le compte a un téléphone, sinon par e-mail : le canal ne se choisit pas. Le personnel ne reçoit
jamais de code et passe par `login/password` avec `totp`.

### Oublis et e-mail

| Route                           | Corps                                                           | Succès                                        |
| ------------------------------- | --------------------------------------------------------------- | --------------------------------------------- |
| `POST /auth/identifier/recover` | `{ phone }` ou `{ email }`                                      | `204` ; l'identifiant est envoyé à ce contact |
| `POST /auth/password/forgot`    | `{ identifier, channel? }` (`"sms"` ou `"email"`)               | `204` ; code par SMS, ou lien par e-mail      |
| `POST /auth/password/reset`     | `{ token, newPassword }` ou `{ identifier, code, newPassword }` | `204`, ferme toutes les sessions              |
| `POST /auth/email/verify`       | `{ token }`                                                     | `204`                                         |

### Compte connecté (session obligatoire)

| Route                     | Corps                                                       | Succès                                |
| ------------------------- | ----------------------------------------------------------- | ------------------------------------- |
| `GET /me`                 |                                                             | `200 Me`                              |
| `PATCH /me/students/{id}` | champs de la fiche, tous facultatifs                        | `200 Student`                         |
| `GET /me/children`        |                                                             | `200 Child[]`                         |
| `POST /me/children`       | `{ firstName, lastName, relationship, …fiche facultative }` | `201 Child`, 15 enfants au plus       |
| `POST /me/email`          | `{ email }`                                                 | `204`, envoie un lien de confirmation |
| `PUT /me/password`        | `{ newPassword, currentPassword? }`                         | `204`, ferme les autres sessions      |

`currentPassword` est obligatoire si `hasPassword` vaut `true`.

```ts
interface Student {
  id: string; // à utiliser dans PATCH /me/students/{id}
  studentNo: string;
  firstName: string;
  lastName: string;
  postName: string | null;
  birthDate: string | null; // AAAA-MM-JJ
  sex: string | null; // "F" | "M"
  profession: string | null;
  city: string | null;
  commune: string | null;
}
type Child = Student & { relationship: string }; // "mother" | "father" | "guardian" | "other"

interface Me {
  id: string;
  identifier: string; // CE27-00042
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null; // toujours confirmé
  hasPassword: boolean;
  createdAt: string;
  roles: { role: ApiRole; campusId: string | null }[];
  student: Student | null; // null pour un compte parent
}
type ApiRole =
  | "STUDENT"
  | "TEACHER"
  | "EVALUATOR"
  | "ENROLLMENT"
  | "FINANCE"
  | "COMPANY"
  | "MANAGEMENT"
  | "ADMIN";
```

Existent aussi `GET /health` et `GET /staff/audit` (direction et administrateurs), inutiles ici.

**Pas encore d'API** pour les programmes, cours, niveaux, inscriptions à un cours, paiements, certificats et chats.
Garde leurs données factices.

### Formats

| Champ                               | Règle                                                                                        |
| ----------------------------------- | -------------------------------------------------------------------------------------------- |
| `phone`                             | E.164 : `+243812345678`                                                                      |
| `email`                             | 254 caractères au plus ; mis en minuscules par l'API                                         |
| `identifier`                        | `CE` + 2 chiffres + `-` + 5 ou 6 chiffres. L'API accepte minuscules, espaces et tiret oublié |
| `code`, `totp`                      | Chaîne de 6 chiffres, zéros en tête compris                                                  |
| `firstName`, `lastName`, `postName` | **50** caractères au plus (le site en accepte 60 : corrige `NAME_RE` et les `maxLength`)     |
| `password`, `newPassword`           | 10 à 128 caractères, sans règle de composition                                               |
| `birthDate`                         | `AAAA-MM-JJ`, de 3 à 100 ans                                                                 |
| `city`, `commune`, `profession`     | Texte libre, 1 à 80 caractères                                                               |

Pour un champ facultatif sans valeur, **n'envoie pas la clé** : `null` et `""` sont refusés.

### Limites de débit

| Action                                           | Limite                                              |
| ------------------------------------------------ | --------------------------------------------------- |
| Demander un code (inscription, connexion, oubli) | 1/min et 5/h par contact ou identifiant             |
| Demander un code, tous comptes confondus         | 20/h par adresse IP                                 |
| Vérifier un code                                 | 10 par 10 min par contact ou identifiant, 30 par IP |
| Se connecter                                     | 5/min par IP, 10 par 10 min par identifiant         |
| Retrouver son identifiant                        | 1/min et 5/h par contact, 20/h par IP               |
| Changer d'e-mail                                 | 1/min et 5/h par compte                             |

Les limites par IP voient aujourd'hui l'adresse du serveur Next.js, pas celle du visiteur (voir 8.2).

## 5. Parcours à mettre en place

### Création de compte (`/creer-un-compte`)

1. Contact → `signup/code`. Compte à rebours de 60 s ; sur `429`, utilise `retryAfter`.
2. Code → `signup/verify` avec le même contact. Garde le contact dans `cali_otp`, à la place du `requestId`.
   - `verified` : garde `signupToken` dans `cali_signup` (15 min), puis étape 3.
   - `existing` : affiche « Vous avez déjà un compte, votre identifiant est CE27-00042 » et un bouton vers
     `/connexion` avec l'identifiant prérempli. N'ouvre pas de session.
3. Informations personnelles → `signup/complete` avec prénom et nom seulement.
4. Avec la session obtenue : `GET /me`, puis `PATCH /me/students/{me.student.id}` avec `postName`, `birthDate`, `city`
   et `commune`. `city` se déduit du groupe de la commune (Kinshasa ou Lubumbashi). Pour `autre`, n'envoie ni `city` ni
   `commune`. Un compte parent n'a pas de fiche : pas de `PATCH`.
   **Si cet appel échoue, le compte existe déjà** : garde la session et laisse compléter la fiche plus tard.
5. **Affiche l'identifiant CALI avant d'entrer dans l'espace** (« Notez-le : il est demandé à chaque connexion »).
   Il est aussi envoyé au contact. `completeSignup` ne peut donc plus rediriger aussitôt.

### Connexion (`/connexion`)

1. Un seul champ : l'identifiant CALI. Retire les onglets SMS / e-mail et le choix du pays de cet écran.
2. « Recevoir un code » → `login/code`, puis `login/code/verify` ; ou mot de passe → `login/password`.
3. Le texte après l'envoi reste neutre : « Si ce compte existe, un code vient d'être envoyé. » L'erreur `noAccount`
   disparaît.
4. Lien « Identifiant oublié ? » → téléphone ou e-mail → `identifier/recover`, avec un message neutre lui aussi.
5. Lien « Mot de passe oublié ? » → `password/forgot`, puis code et nouveau mot de passe → `password/reset`.

Après toute connexion, lis `GET /me` pour connaître le rôle, puis ouvre la session du site :

| `roles` contient                         | Espace du site                                 |
| ---------------------------------------- | ---------------------------------------------- |
| `STUDENT`, avec `student` non nul        | `apprenant`                                    |
| `STUDENT`, avec `student: null` (parent) | à décider (8.1)                                |
| `TEACHER`                                | `formateur`                                    |
| `COMPANY`                                | `entreprise`                                   |
| autre (personnel)                        | aucun espace : refuser et déconnecter de l'API |

La case « Rester connecté » garde son effet sur le cookie du site (`sessionCookieOptions`) ; ne l'envoie plus à l'API.

### Deux pages à créer pour les liens reçus par e-mail

| Lien envoyé                             | Page                     | Action                        | Validité |
| --------------------------------------- | ------------------------ | ----------------------------- | -------- |
| `<site>/connexion/mot-de-passe#token=…` | Nouveau mot de passe     | `password/reset` avec `token` | 30 min   |
| `<site>/connexion/email#token=…`        | Confirmation de l'e-mail | `email/verify` avec `token`   | 24 h     |

- Les liens n'ont pas de préfixe de langue ; la redirection de next-intl convient, le navigateur conserve le fragment.
- Le jeton est dans le **fragment** (`#`) : le serveur ne le reçoit pas. Lis `window.location.hash` dans un composant
  client, efface-le avec `history.replaceState`, puis passe le jeton à une server action.
- Le jeton ne sert qu'une fois. Déclenche l'appel **au clic**, pas dans un `useEffect` : en développement, React exécute
  les effets deux fois et le second appel échouerait.

## 6. Session révoquée : éviter la boucle de redirection

Le cookie du site peut rester valide alors que l'API a fermé la session (déconnexion partout, mot de passe changé,
compte désactivé). `src/proxy.ts` renvoie alors `/connexion` vers l'espace, et l'espace vers `/connexion`, sans fin.

Sur un `401 UNAUTHENTICATED`, un composant serveur ne peut pas effacer de cookie. Redirige vers une route dédiée (par
exemple `src/app/api/session/expired/route.ts`) qui efface le cookie du site, puis renvoie vers `/{langue}/connexion`.
Valide la langue et n'accepte aucune URL de retour externe.

Une panne (`5xx`, délai dépassé) n'est **pas** une session expirée : garde le cookie et affiche l'indisponibilité.

## 7. Fichiers à modifier et vérification

| Fichier                                    | Travail                                                                             |
| ------------------------------------------ | ----------------------------------------------------------------------------------- |
| `src/lib/server/auth-api.ts` et son test   | Réécrire l'interface, le client HTTP et la maquette sur la section 4                |
| `src/lib/actions/auth.ts` et son test      | Nouveaux parcours (section 5), nouvelles erreurs                                    |
| `src/lib/session.ts`                       | Renommer le cookie ; `token` porte la paire `cali_session=…`                        |
| `src/components/auth/*`                    | Connexion par identifiant, écran de l'identifiant, « contact déjà inscrit », oublis |
| `src/lib/schemas/identity.ts`, `signup.ts` | Schéma de l'identifiant CALI ; noms à 50 caractères                                 |
| `src/lib/server/otp.ts`, `AuthFlow.tsx`    | Délai de renvoi : 60 s                                                              |
| `src/lib/server/space.ts`                  | `getShellUser` lit `GET /me`                                                        |
| `messages/fr.json`, `messages/en.json`     | Nouveaux textes ; `otp.expiry` : 5 minutes au lieu de 10                            |
| `.env.example`, `docs/api/auth.md`         | Chemin `/api/v1` ; remplacer l'ancien contrat par un renvoi vers ce document        |

Garde la maquette quand `API_URL` est absent, avec la nouvelle interface.

**En local** : l'API doit tourner sur le port 4000 (démarrage dans le README du dépôt back-end) ; mets
`API_URL=http://localhost:4000/api/v1` dans `.env.local`. Tous les SMS et e-mails arrivent dans Mailpit,
`http://localhost:8025`. Utilise des contacts inventés. En testant en boucle, tu atteindras vite les limites de débit :
un `429` n'est pas un bug.

**C'est terminé quand :**

- [ ] inscription par e-mail et par téléphone, identifiant affiché, fiche complétée dans `GET /me` ;
- [ ] inscription avec un contact déjà inscrit : identifiant proposé, pas de session ouverte ;
- [ ] connexion par code et par mot de passe ; identifiant inconnu : aucun indice à l'écran ;
- [ ] code faux, code expiré, `429` avec délai : un message juste pour chacun ;
- [ ] identifiant oublié, mot de passe oublié par SMS et par lien, confirmation d'e-mail ;
- [ ] déconnexion : l'ancien jeton reçoit `401` sur `GET /me` ;
- [ ] session révoquée côté API : retour à la connexion, sans boucle ;
- [ ] aucun appel à l'API depuis le navigateur (onglet Réseau) ;
- [ ] `pnpm check` passe, avec et sans `API_URL`.

## 8. Questions ouvertes : ne pas trancher seul

### 8.1 Profils « Formateur » et « Entreprise / tuteur »

L'API ne crée que des comptes `student` et `parent`. Un formateur ou une entreprise ne peut pas s'inscrire seul, et le
statut `en_attente` n'existe pas. `parent` pourrait correspondre à « tuteur », mais le site n'a pas encore de rôle de
session `tuteur`.

En attendant la décision : n'envoie **jamais** ces profils comme `student`. Branche le profil « Apprenant » et signale
que les deux autres sont en attente.

### 8.2 Limites par adresse IP

Comme tous les appels viennent du serveur Next.js, les visiteurs partagent les mêmes limites : 5 connexions par minute
et 20 codes par heure **pour tout le site**. Sans effet en développement, bloquant avant la mise en production. Le
back-end doit fixer comment recevoir l'adresse du visiteur ; n'ajoute pas d'en-tête `X-Forwarded-For` de ta propre
initiative.
