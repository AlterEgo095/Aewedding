# Contribuer — AE Weddings

SaaS multi-tenant de mariages (Next.js 16 App Router · TypeScript · Prisma).
Design Or & Noir, instructions et commentaires de code en français.

## Prérequis

- **Bun** — gestionnaire utilisé dans ce dépôt (les scripts `db:*` l'invoquent).
- Node 20+ (runtime Next.js), PostgreSQL 16 en production (aucun serveur requis
  en développement : le sandbox tourne sur un miroir SQLite).

Installation : `bun install` puis copier `.env.example` vers `.env` et ajuster.

## Schémas Prisma — RÈGLE IMPORTANTE

Deux fichiers, un seul est éditable :

| Fichier                       | Statut                                                      |
| ----------------------------- | ----------------------------------------------------------- |
| `prisma/schema.prisma`        | **SOURCE CANONIQUE** — PostgreSQL 16 (production VPS). Toute évolution de modèle s'écrit ICI, et nulle part ailleurs. |
| `prisma/schema.sqlite.prisma` | **MIROIR GÉNÉRÉ** — développement local / sandbox. ⚠️ NE JAMAIS L'ÉDITER À LA MAIN. |

Workflow pour toute évolution de modèle (nouveau modèle, colonne, index…) :

1. Écrire la modification dans `prisma/schema.prisma` uniquement.
2. Régénérer le miroir : `bun run db:sync-sqlite`.
3. Appliquer aux bases :
   - dev local (SQLite) : `bun run db:push` ;
   - PostgreSQL : `bun run db:migrate` (crée la migration) — production :
     `bun run db:migrate:deploy` uniquement.
4. Committer **les deux fichiers** ensemble.

Le script est déterministe : `bun run db:sync-sqlite -- --check` vérifie que le
miroir est synchronisé sans rien écrire (exit 1 sinon) — utilisable en CI.

## Commandes usuelles

| Commande                     | Rôle                                                        |
| ---------------------------- | ----------------------------------------------------------- |
| `bun run dev`                | Serveur de développement (:3000)                             |
| `bun run lint`               | ESLint — doit passer (exit 0) avant tout push                |
| `bunx tsc --noEmit`          | Typecheck strict — doit passer (exit 0) avant tout push      |
| `bun run test`               | Tests Vitest — job `test` du CI. Périmètre verrouillé à `tests/` par `vitest.config.ts` (les dépôts tiers git-ignorés sous `_audit/` ne sont jamais scannés). L'isolation multi-tenant est couverte par les 4 cas de `tests/tenancy/` (base SQLite dédiée créée par `tests/setup.ts`). |
| `bun run build`              | Build production (output standalone)                         |
| `bun run db:push`            | Schéma → base SQLite locale (miroir)                         |
| `bun run db:sync-sqlite`     | Régénère `schema.sqlite.prisma` depuis le canonique          |
| `bun run db:migrate`         | Migration PostgreSQL (dev)                                   |
| `bun run db:migrate:deploy`  | Applique les migrations PostgreSQL (production)              |
| `bun run db:migrate:from-sqlite` | Import des données SQLite → PostgreSQL                   |
| `bun audit --audit-level=critical` | Audit supply-chain — bloque sur toute vulnérabilité critique |

## Pipeline CI (`.github/workflows/ci.yml`)

Cinq jobs séquentiels s'exécutent sur chaque push vers `main` (et vers
`ci-setup` pour la validation pré-merge) et sur chaque PR vers `main` :

| Job            | Contenu                                                                 |
| -------------- | ----------------------------------------------------------------------- |
| `validate`     | `bun install --frozen-lockfile` → `prisma generate` (miroir SQLite) → `tsc --noEmit` → `lint` → `db:sync-sqlite --check` → audit (`critical` bloquant, rapport `high`) |
| `test`         | Vitest : smoke test + 4 cas d'isolation multi-tenant (`tests/tenancy/`, base SQLite dédiée) |
| `build`        | `next build` production (miroir SQLite, `DATABASE_URL=file:./ci-build.db`) |
| `migrate-check`| `prisma migrate deploy` + détection de drift sur PostgreSQL 16 réel (service CI) |
| `security`     | TruffleHog — secrets vérifiés (historique git complet)                  |

## Protections de branche recommandées (GitHub)

À configurer une fois le premier run CI vert —
**Settings → Branches → Add branch ruleset** sur `main` :

1. **Restrict pushes** : push direct interdit sur `main` (tout changement
   passe par une branche + Pull Request).
2. **Required status checks** — les cinq checks ci-dessus doivent être
   verts avant merge :
   - `Validate (generate · tsc · lint · sync · audit)`
   - `Test (vitest)`
   - `Build (next build · standalone)`
   - `Migrate check (PostgreSQL 16 réel)`
   - `Security (TruffleHog)`
3. **Require a pull request before merging** — 1 approbation minimum.
4. **Require linear history** — pas de merge commit : rebase/squash
   uniquement (l'historique reste lisible pour `git bisect` et les audits).
5. Recommandé : *Require branches to be up to date before merging* (le PR
   doit être rebasé sur `main` avant le merge — évite les surprises de drift).

Tant que ces règles ne sont pas actives, la discipline manuelle s'applique :
**ne jamais pousser directement sur `main`** ; passer par une branche et un
PR dont tous les checks sont verts.

## Temps réel (Socket.IO)

Le service `mini-services/realtime-service` (:3003) est joint par le navigateur
via `src/lib/realtime.ts` :

- production : défaut `/socket.io` (Nginx proxifie vers realtime:3003) ;
- sandbox / dev local : `NEXT_PUBLIC_REALTIME_URL=/?XTransformPort=3003` dans
  `.env.local` (non commité).

## Qualité avant push

1. `bun run lint` → exit 0.
2. Les flux existants restent non régressifs : recherche d'invitation,
   RSVP (`/m/[slug]/invitation/[token]`), portail public `/m/[slug]`.
3. Isolation multi-tenant : toute route API requête via les gardes de
   `src/lib/tenancy.ts` — jamais d'accès direct aux tables métier.
4. CSRF : toute NOUVELLE route API mutante (POST/PUT/PATCH/DELETE hors
   allowlist) appelle `assertCsrf(request)` en tête de handler — mécanisme,
   allowlist et test via `docs/SECURITY.md` §1.
5. Stockage : toute lecture/écriture de fichier média passe par
   `getStorageProvider()` (`src/lib/storage/`) — jamais `fs` directement.

## Phase 7.5 — Server Actions Foyers (`src/lib/households.ts`)

Les actions Household appliquent la même discipline de sécurité que les
route handlers : garde multi-tenant en première ligne, lookup filtré par
tenant, erreur uniforme. L'identité est passée EXPLICITEMENT en premier
paramètre (`userId`) — la route ou le contexte appelant fournit
`requireUser().id` ; les suites Vitest appellent les fonctions directement
avec des userId de fixtures (aucun mock de session). Invariant transversal :
le statut RSVP d'un foyer est TOUJOURS calculé à la volée, jamais stocké.

### Tableau récapitulatif — les 5 Server Actions Foyers (Phase 7.5-3e + 4a) + export CSV foyer (4b)

| Action | Signature | Garde | Rôle minimum | Lookup filtré | 404 uniforme |
|---|---|---|---|---|---|
| `createHouseholdWithGuests` | `(userId, weddingId, input)` | `assertWeddingWrite` | planner | n/a (création) | n/a |
| `getHouseholdRsvpStatus` | `(userId, weddingId, householdId)` | `assertWeddingRead` | observer | `{ id, weddingId }` | oui |
| `moveHouseholdToTable` | `(userId, weddingId, householdId, tableNumber)` | `assertWeddingWrite` | planner | `{ id, weddingId }` | oui |
| `addGuestToHousehold` | `(userId, weddingId, householdId, guestInput)` | `assertWeddingWrite` | planner | `{ id, weddingId }` | oui |
| `deleteHousehold` | `(userId, weddingId, householdId)` | `assertWeddingWrite` | planner | `{ id, weddingId }` | oui |
| `POST .../households/[id]/move` | `(userId, weddingId, householdId, tableNumber)` | `assertWeddingWrite` | planner | `{ id, weddingId }` | oui |
| `POST .../households/reconcile` | `(userId, weddingId)` | `assertWeddingWrite` | planner | n/a (bulk) | n/a |
| `GET .../households/[id]/export` | `(userId, weddingId, householdId)` | `assertWeddingRead` | observer | `{ id, householdId, weddingId }` | oui |

Note 4b : la dernière ligne est la ROUTE d'export CSV d'un foyer (lecture,
aucune mutation) — réutilise le générateur CSV Phase 7 (`src/lib/csv.ts` :
BOM UTF-8, séparateur `;`, échappement — logique non dupliquée), une ligne
par invité, liens d'invitation tokenisés via `resolvePublicBaseUrl`
(`NEXT_PUBLIC_APP_URL` sinon origine de la requête).

Notes 4a : `addGuestToHousehold` force `isPrimary: false` (le contact
principal d'un foyer est posé à la création) et laisse le guestToken au
défaut Prisma (`@default(uuid())` — assertion dans les tests, P1).
`deleteHousehold` supprime le foyer ET ses membres en transaction (cascade
explicite, retour `{ deletedGuestCount }` ; un foyer vide se supprime sans
erreur, `deletedGuestCount = 0`).

HORS PÉRIMÈTRE 4a : `assignGuestToHousehold` (réassignation d'un invité
existant vers un foyer, sans duplication) — à implémenter en 4b/5 ; elle
PRÉSERVERA le `guestToken` du guest déplacé (le lien d'invitation personnel
ne doit jamais changer). En attendant, « Créer un nouveau foyer avec cet
invité » du dashboard duplique l'invité (une copie rejoint le nouveau foyer,
l'original reste orphelin) — comportement assumé, documenté dans l'UI.

« Rôle minimum » = le plus bas niveau de `WeddingRole` autorisé : un
`observer` est refusé en écriture (403) même sur son propre mariage ; le
`super_admin` plateforme passe toujours (bypass modération). Un manager
hors-tenant reçoit 403 sur le mariage étranger (garde) et 404 UNIFORME
quand il référence une ressource étrangère avec son propre `weddingId`
(lookup filtré — aucune énumération inter-tenants).

La suite transversale `tests/households/cross-tenant-household.test.ts`
(3e) prouve ces invariants sous les 5 configurations de rôle : owner,
planner, observer, super_admin, manager hors-tenant — chaque test de
refus vérifie l'état de la base APRÈS le throw (aucune écriture partielle).

### Phase 7.5-5 — Le plan de table opère PAR FOYER (blocs insécables)

Depuis le rétrofit Étape 5, le plan de table ne manipule plus des invités
individuels mais des FOYERS ENTIERS :

> **Le plan de table opère désormais par foyer. Déplacements individuels
> interdits dans l'UI pour les membres de foyer ; `PATCH /api/guests` reste
> accessible aux orphelins** (invités sans foyer — comportement Phase 7
> conservé pour eux).

- **Déplacement d'un foyer entier** : `POST
  /api/weddings/[weddingId]/households/[householdId]/move` (wrapper fin sur
  `moveHouseholdToTable`, 3d) — un seul `updateMany` transactionnel sur
  `{ householdId, weddingId }` ; `tableNumber: null` libère TOUT le foyer.
- **Réunification auto (décision D-B)** : au montage du plan de table, si un
  foyer est DISPERSÉ (≥ 2 valeurs distinctes de `tableNumber` parmi ses
  membres, `null` comptant comme une valeur — héritage Phase 7), l'UI appelle
  `POST /api/weddings/[weddingId]/households/reconcile` puis re-fetch, et le
  toast rend l'opération visible (jamais silencieuse : noms si ≤ 3 foyers,
  compteur sinon). **Règle A5** : si tous les membres ont des tables
  distinctes (ex. Jean@1, Marie@2, Paul@3), la table du PRIMARY (Jean@1)
  gagne — le primary est TOUJOURS la référence de réunification, quelle que
  soit la fréquence des autres tables ; si le primary est sans table, la
  table la plus fréquente l'emporte (égalité → plus petit numéro).
  `reconcileHouseholdTables` skip les foyers cohérents, vides, et ceux dont
  la table cible n'existe plus (pas de fallback) ; UNE seule transaction
  contenant N `updateMany`, `console.warn` diagnostique si N > 50 (A6, sans
  blocage ni chunking).
- **Surbooking** : toléré côté serveur (décision 3d), alerté côté UI —
  `AlertDialog` avant validation (Annuler / « Assigner quand même », D-D).
  Les déclinés sont HORS remplissage (D-C) : la barre et l'alerte comptent
  uniquement les places non déclinées (`tableOccupancy`,
  `src/lib/seating-groups.ts`).
- **Foyers déclinés** (`all_declined`) : GRISÉS dans l'UI, jamais masqués
  (D-C), hors calcul de remplissage.
- **Badges RSVP agrégés** : variants `success` / `warning` / `danger` /
  `outline` de `AeBadge` livrés en 4a (A10 — aucun nouveau variant ;
  contraste ≥ 4,5:1 sur fond #0b0b0d vérifié en 4a).
- Le helper pur `src/lib/seating-groups.ts` (`groupHouseholdUnits`,
  `householdTargetTable`, `tableOccupancy`, `willOverbook`) porte la logique
  d'affichage — alignée sur `reconcileHouseholdTables` pour la règle de cible
  (A5, algorithme partagé, deux usages).

### `getHouseholdRsvpStatus(userId, weddingId, householdId)`

Résumé RSVP agrégé d'un foyer. Ordre d'exécution strict :

1. `assertWeddingRead(userId, weddingId)` EN PREMIÈRE ligne — aucun lookup
   du foyer avant le garde (pas de leak de timing sur l'existence) ;
2. lookup UNIQUE filtré par `{ id: householdId, weddingId }` avec include
   `guests.rsvpStatus` — aucune requête secondaire ;
3. `ApiError(404, "Foyer introuvable.")` UNIFORME : aucune distinction
   « n'existe pas » / « appartient à un autre mariage » (pattern
   `getGuestBySlugAndToken`, audité Phase 5 — pas d'énumération
   inter-tenants) ;
4. statut calculé via `computeHouseholdRsvpStatus()` (`src/lib/api-helpers.ts`,
   réutilisée — jamais dupliquée) : `all_confirmed`, `all_declined`,
   `none_confirmed` (aucun confirmé), `partial` ;
5. retour `{ status, confirmedCount, pendingCount, declinedCount,
   totalCount }` — « maybe » compté comme absence de réponse.

Toute nouvelle action Household DOIT reproduire cet ordre :
`assert → lookup filtré par tenant → calcul/écriture`.

## Agent IA — Outils Phase 7.5 (`src/lib/ai-tools.ts`)

Phase 7.5-6 adapte l'agent IA à la notion de foyer. Les outils sont des
**wrappers fins** sur les Server Actions de `@/lib/households` (aucune
logique dupliquée) ; `executeAiTool` rejette tout nom hors `AI_TOOL_NAMES`
et convertit les `ApiError` (400/403/404/409) en **rapports lisibles** que
le LLM peut auto-corriger — aucune exception ne remonte au flux SSE.

| Tool | Args | Server Action appelée | Comportement en cas d'erreur |
|---|---|---|---|
| `addGuestsBulk` | `{ guests: [ {name, email?} \| {householdName, members:[{name, email?, isChild?, age?}]} ] }` (≤ 50 membres/appel) | `createHouseholdWithGuests` (nouveau foyer) ou `addGuestToHousehold` (merge) | Zod invalide → `ok:false` avec format attendu ; cross-tenant → 403 catchée ; > 1 foyer homonyme → `ApiError(400)` « Plusieurs foyers correspondent à 'X'. Précisez par ID : […] » |
| `moveHouseholdToTable` | `{ householdId?, householdName?, tableNumber: number\|null }` | `moveHouseholdToTable` (3d) | 400 « Table X introuvable » → + « Tables disponibles : […] » ; 404 → + « Foyers disponibles : […] » ; ambiguïté nom → `ApiError(409)` avec IDs |
| `reconcileHouseholdTables` | `{}` | `reconcileHouseholdTables` (5) | 0 foyer dispersé → `ok:true` « Aucun foyer dispersé » ; erreurs de garde → rapport lisible |
| `getHouseholdRsvpStatus` | `{ householdId?, householdName? }` | `getHouseholdRsvpStatus` (3c) | 404 uniforme → + « Foyers disponibles : […] » |
| `getWeddingStats` (enrichi) | `{}` | — (lecture directe) | rapport étendu : foyers par statut (`computeHouseholdRsvpStatus` réutilisée), enfants, choix de repas |

**Résolution de foyer** : par `householdId` (prioritaire) OU `householdName`
(trim + insensible à la casse, comparaison **JS** — SQLite ne supporte pas
`mode: "insensitive"` de Prisma, comportement identique PostgreSQL). Plus
d'un foyer homonyme → `ApiError(409)` avec la liste des IDs (décision A1) :
l'IA réessaie avec l'ID fourni par le contexte du prompt.

**`deleteHousehold` n'est PAS exposé à l'IA** (décision de sécurité 7.5-6) :
aucun tool de suppression n'existe ; `executeAiTool` répond « Outil inconnu »
avec la liste des outils disponibles, et le prompt système contient la règle
« les suppressions se font manuellement depuis le tableau de bord ».

**`addGuestsBulk` est rétrocompatible** : le format plat Phase 6
`[{ name, email }]` crée toujours des invités individuels (orphelins) ; le
format foyer `[{ householdName, members }]` crée/enrichit des foyers ; les
deux formats sont mélangeables dans le même appel. `isPrimary` fourni par le
modèle est accepté puis ignoré (invariant 3b : le premier membre devient le
contact du foyer). Retour structuré dans `AiToolResult.data` :
`{ createdHouseholds, mergedIntoExisting, orphans, createdGuests }`.

**Surbooking (décision A4)** : le tool IA `moveHouseholdToTable` ne bloque
pas sur surbooking (décision 3d, Server Action assigne quand même). La
confirmation est une règle de prompt (LLM discretion) : le contexte injecté
au prompt inclut `plan_de_table` (couverts placés vs capacité de
`WeddingTable.capacity`) et la règle 9 demande de confirmer avant tout
déplacement créant un dépassement. Si un abus est observé en production,
envisager un arg `confirmOverbook?: boolean` en Phase 10 (hardening).

**Champ `data` (A3)** : `AiToolResult.data?: Record<string, unknown>` porte
la charge utile structurée (assertions de tests, diagnostics). La route
`/api/chat` déstructure explicitement `{ ok, report, summary }` avant
l'émission SSE — `data` reste STRICTEMENT côté serveur (jamais sérialisé au
client, jamais doublé dans le flux).

**Tests** (`tests/ai-tools/`) : les outils sont testés DIRECTEMENT via
`executeAiTool` (fixtures tenancy réelles, Prisma SQLite) — aucun appel LLM
ni mock de session (décision D-E). Le contrat du prompt est verrouillé par
`tests/ai-tools/prompt.test.ts` (keywords présents, `deleteHousehold`
absent).
