# Sécurité — AE Weddings

Ce document décrit les mécanismes de sécurité applicatifs du projet, leur
implémentation et les garde-fous de test qui les verrouillent en CI. Les
commentaires de code et ce document sont en français par convention du dépôt.

---

## 1. Protection CSRF — « Double-Submit Cookie » (Étape 4)

### 1.1 Menace couverte

La Cross-Site Request Forgery (CSRF) exploite le fait qu'un navigateur envoie
automatiquement les cookies de session (`ae_session`, httpOnly) avec chaque
requête vers notre origine — y compris les requêtes déclenchées par un site
tiers malveillant (form auto-posté, image, fetch cross-site). Sans défense,
un attaquant peut faire exécuter des mutations authentifiées à l'insu de
l'utilisateur (modifier les paramètres d'un mariage, ajouter des invités,
publier…).

### 1.2 Mécanisme (pattern OWASP double-submit cookie)

Le token CSRF ne vit QUE côté navigateur (cookie lisible + header), jamais
en base ni en session : aucune donnée serveur à purger, aucune variante
synchronizer-token à stocker.

1. **Semis** — le middleware global (`src/middleware.ts`) pose le cookie
   `csrf-token` (valeur : `crypto.randomUUID()`, ~122 bits d'entropie) sur
   les navigations GET/HEAD qui n'en portent pas encore. Le cookie est :
   - `httpOnly: false` — le JS client DOIT le lire pour le renvoyer en header
     (c'est la définition même du double-submit) ;
   - `sameSite: "lax"` — jamais envoyé par une requête cross-site POST ;
   - `secure: true` en production (HTTPS) ;
   - `path: "/"`.
2. **Renvoi** — l'intercepteur fetch client (`src/lib/csrf-client.ts`,
   installé une fois par le `<CsrfProvider />` du layout racine) joint
   automatiquement le header `x-csrf-token` (valeur du cookie) à toute
   requête mutante (`POST`, `PUT`, `PATCH`, `DELETE`). Aucun composant
   n'a besoin d'être modifié : tous les fetch existants (dashboard,
   galerie, paramètres, programme, Studio IA, RSVP) sont instrumentés.
3. **Vérification** — la requête est refusée (**403**) si le header et le
   cookie sont absents, vides ou différents. La comparaison est à temps
   constant (`timingSafeEqualStr`).

La vérification s'applique à DEUX niveaux (défense en profondeur) :
- **défense primaire** : le middleware (s'applique à toutes les routes) ;
- **défense secondaire** : `assertCsrf(request)` appelé en tête de chaque
  route handler mutant sensible (`src/lib/csrf-guard.ts`) — si le middleware
  est désactivé ou mal configuré, la faille ne s'ouvre pas. Routes couvertes
  par le garde : auth (login/register/logout), weddings (création,
  paramètres, publication, invités, programme, médias), admin (création,
  délégation, suspension).

### 1.3 Pourquoi un site tiers ne peut pas contourner

- Il ne peut pas LIRE notre cookie `csrf-token` (Same-Origin Policy) → il
  ne peut pas remplir le header avec la bonne valeur.
- Il ne peut pas ÉCRIRE un cookie sur notre origine (domaine distinct).
- S'il ne remplit pas le header : header ≠ cookie → 403.
- `sameSite: lax` bloque en outre l'envoi même du cookie sur les POST
  cross-site : double protection.

### 1.4 Routes exemptées (allowlist)

La décision est centralisée dans `shouldEnforceCsrf()` (`src/lib/csrf.ts`) :

| Route | Correspondance | Raison — protection de substitution |
|---|---|---|
| `/api/chat` | **exacte** | SSE du Studio IA. Authentifiée par session + `assertWeddingWrite` DANS la route. L'exemption est exacte : `/api/chatbot` ou `/api/chat/x` restent protégés. |
| `/api/m/…` | préfixe répertoire | Portail PUBLIC sans session : recherche d'invitation et RSVP par token. Protection par résolution conjointe (slug de mariage **publié et non suspendu** + token d'invité) + rate-limit par IP + longueurs minimales — cf. `src/lib/tenancy.ts` (cas 3 & 4 des tests d'isolation). |

### 1.5 Server Actions (réserve)

Le projet n'utilise pas de Server Actions (politique : routes API uniquement).
Si une Server Action venait à être introduite : importer `assertCsrf` n'y
est PAS applicable directement (les Server Actions transportent déjà un
token anti-CSRF propre au framework). Les nouvelles routes API mutantes
doivent en revanche appeler `assertCsrf(request)` — la convention est
documentée dans `CONTRIBUTING.md` et verrouillée par la revue CI.

### 1.6 Test de la protection

```bash
# 1. Semer un cookie (n'importe quelle navigation GET pose le cookie) :
curl -s -c jar.txt http://localhost:3000/ -o /dev/null

# 2. POST sans header → 403 REFUSÉ :
curl -s -o /dev/null -w "%{http_code}\n" -b jar.txt -X POST \
  http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" -d '{"email":"x@y.z","password":"x"}'
# → 403

# 3. POST avec cookie = header → la requête passe (401 identifiants invalides) :
TOKEN=$(grep csrf-token jar.txt | awk '{print $7}')
curl -s -o /dev/null -w "%{http_code}\n" -b jar.txt -X POST \
  http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -H "x-csrf-token: $TOKEN" \
  -d '{"email":"x@y.z","password":"x"}'
# → 401 (la protection CSRF laisse passer, l'auth échoue normalement)

# 4. Portail public exempté → PAS de 403 CSRF (404 site inconnu) :
curl -s -o /dev/null -w "%{http_code}\n" -X POST \
  http://localhost:3000/api/m/inconnu/invitation/inconnu/rsvp
# → 404
```

Tests unitaires : `tests/csrf/csrf.test.ts` (exigence « un POST sans token
échoue », allowlist, timing-safe, parsing des cookies) — exécutés en CI
(job `test`).

### 1.7 Limites connues (acceptées)

- Un sous-domaine compromis pourrait poser un cookie sur le domaine parent
  (cookie tossing). Mitigation applicative existante : sessions révoquables
  et rate-limits ; mitigations infra recommandées sur le VPS : un seul
  sous-domaine applicatif et l'attribut `__Host-` n'est pas utilisable ici
  (le cookie doit rester lisible par JS, `__Host-` impose httpOnly… non,
  `__Host-` n'impose PAS httpOnly mais exige Secure + Path=/ + pas de
  Domain — renommage possible en production HTTPS : `__Host-csrf-token`,
  à synchroniser avec `CSRF_COOKIE_NAME`).
- Le token est un cookie de session (sans Max-Age) : il disparaît à la
  fermeture du navigateur — comportement voulu (regénéré au retour).

---

## 2. Stockage des fichiers — abstraction `StorageProvider` (Étape 5)

### 2.1 Conception

Le code applicatif ne touche JAMAIS au système de fichiers directement :
toutes les opérations média passent par l'interface
`src/lib/storage/index.ts` :

```ts
interface StorageProvider {
  readonly id: "local" | "s3";
  upload(file: Buffer, path: string, contentType: string): Promise<string>;
  delete(path: string): Promise<void>;
  getUrl(path: string): string;
}
```

- `upload()` retourne l'URL à stocker en base (colonne `Media.url`) ;
- la factory `getStorageProvider()` lit `STORAGE_PROVIDER`
  (`local` par défaut, `s3` sinon — fail-fast sur valeur inconnue ou config
  incomplète : jamais de bascule silencieuse).

### 2.2 Providers

| Provider | Activation | Comportement |
|---|---|---|
| `LocalStorageProvider` (`src/lib/storage/local.ts`) | défaut (`local`) | Écrit dans `uploads/{weddingId}/{mediaId}.webp` (fs), supprime en best-effort, `getUrl` → `/api/media/{mediaId}` — comportement historique EXACT (non-régression du schéma de données). Guard anti-traversée de répertoires. |
| `S3StorageProvider` (`src/lib/storage/s3.ts`) | `STORAGE_PROVIDER=s3` | STUB prêt pour MinIO/S3/AWS : `getUrl` fonctionnelle (`endpoint/bucket/key`), upload/delete lèvent une erreur explicite tant que `@aws-sdk/client-s3` n'est pas installé et implémenté (procédure dans l'en-tête du fichier). |

### 2.3 Servage et politique de visibilité

La route `GET /api/media/[mediaId]` reste le point d'entrée unique :

- contrôle de visibilité AVANT tout accès au fichier : mariage publié et
  non suspendu → servi ; sinon membre du tenant (ou super_admin) uniquement ;
  tout autre cas → 404 (aucune fuite d'existence) ;
- provider `local` : lecture fs du fichier pré-optimisé (WebP ≤ 1920 px) ;
- provider `s3` : redirection 302 vers l'URL objet (le contrôle de
  visibilité reste appliqué avant la redirection).

### 2.4 Bascule local → S3

- Zéro refactor applicatif : `STORAGE_PROVIDER=s3` + variables
  `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` ;
- Les URLs déjà stockées en base (`/api/media/{id}`) restent fonctionnelles
  (redirection) ;
- ⚠️ la bascule ne MIGRE PAS les fichiers existants (cf.
  `docs/DEPLOY-VPS.md` §7 pour le conteneur MinIO et la procédure).

### 2.5 Tests

`tests/storage/storage.test.ts` : upload réel dans un répertoire temporaire,
URL servable identique à l'ancienne (`/api/media/{mediaId}`), suppression
best-effort, guard traversée, factory (défaut / s3 / fail-fast), stub S3
(getUrl + erreurs explicites). Les tests d'upload existants (route media)
repassent inchangés — job `test` en CI.

---

## 3. Rappel des protections transverses existantes

| Mécanisme | Emplacement | Verrou de test |
|---|---|---|
| Isolation multi-tenant (équivalent RLS) | `src/lib/tenancy.ts` — tout accès métier passe par les gardes (`assertWeddingAccess/Role/Write`, `PUBLISHED_FILTER`, tokens résolus avec le slug) | `tests/tenancy/` — 4 cas (accès, rôles, portail public, tokens) |
| Rate limiting par IP | `src/lib/rate-limit.ts` — login (10/min), register (8/min), RSVP (12/min), recherche, admin | couvert par les gardes applicatifs |
| Sessions | `src/lib/auth.ts` — cookie httpOnly, révocation en base, TTL | flows login/logout |
| Minimisation des données publiques | recherche d'invitation (nom + token uniquement), compteur d'invités booléen | `tests/tenancy/public-portal.test.ts` |
| Secrets | jamais commités (TruffleHog en CI, historique complet) | job `security` |

## 4. Ajouter une nouvelle route API mutante — checklist

1. Appeler `assertCsrf(request)` en tête du handler (défense en profondeur).
2. Authentification : `requireUser()` (ou `requireSuperAdmin()`).
3. Isolation : passer par les gardes de `src/lib/tenancy.ts` — jamais
   d'accès direct aux tables métier.
4. Rate limit si la route est exposée sans session ou coûteuse.
5. Ajouter un test dans `tests/` si le comportement est un invariant de
   sécurité (il sera exécuté par le job `test` du CI à chaque PR).
