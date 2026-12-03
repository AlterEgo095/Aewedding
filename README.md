<div align="center">

# AE Weddings

**Plateforme SaaS multi-tenant de création de mariages assistée par IA**

Design *Royal Tech* — Or & Noir · Glassmorphism · Typographie Cinzel

![AE Weddings — Hero](public/images/hero-ambient.png)

[![CI](https://github.com/AlterEgo095/Aewedding/actions/workflows/ci.yml/badge.svg)](https://github.com/AlterEgo095/Aewedding/actions/workflows/ci.yml)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS 4](https://img.shields.io/badge/Tailwind_CSS-4-06b6d4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Prisma](https://img.shields.io/badge/Prisma-6-2d3748?logo=prisma&logoColor=white)](https://www.prisma.io)
[![License: Private](https://img.shields.io/badge/License-Propri%C3%A9taire-gold)](#licence)

</div>

---

## Vue d'ensemble

AE Weddings permet aux planners et aux couples de créer, mettre en scène et diffuser des
invitations de mariage haut de gamme. Un assistant IA conversationnel génère le thème visuel,
l'invitation et les campagnes d'invités, tandis que chaque invité répond au RSVP via un lien
personnel unique — sans compte à créer.

- **Multi-tenant strict** : chaque mariage est un tenant isolé ; toutes les données métier
  portent un `wedding_id` vérifié à chaque requête.
- **Invitations générées par IA** : thème, textes et mise en page pilotés par le chat.
- **Portail invité sans friction** : réponse RSVP par token UUID personnel.

## Fonctionnalités par phase

Génération 2 de la plateforme — administration complète + diffusion publique :

| Phase | Contenu | État |
|:-----:|---------|:----:|
| 1 | Design system *Royal Tech* (Or & Noir), composants `ae/*`, landing page | ✅ |
| 2 | Schéma multi-tenant (Prisma), authentification scrypt + sessions httpOnly, garde d'isolation équivalent RLS (`src/lib/tenancy.ts`) | ✅ |
| 3 | Dashboard planner, agent IA conversationnel (thème, invitation, invités), *Split View* + Live Preview | ✅ |
| 4 | Portail invité (enveloppe animée, RSVP temps réel Socket.IO) — migré en phase 8 sous `/m/[slug]/invitation/[token]` | ✅ |
| 5 | **Back-office Super Admin** : liste globale des mariages, création + délégation à un gestionnaire, modération (suspendre / reprendre la main) | ✅ |
| 6 | **Espace Gestionnaire** : paramètres du mariage (date, lieu, carte, WhatsApp), galerie photos (upload WebP via sharp), programme de la journée, bouton *Publier* (`/m/[slug]`) | ✅ |
| 7 | **Site public** `/m/[slug]` : hero photo + compte à rebours, WhatsApp flottant, timeline du programme, carte Google Maps, galerie Masonry + visionneuse | ✅ |
| 8 | **Recherche d'invitation** : `findGuestByName` insensible aux accents + invitation personnelle `/m/[slug]/invitation/[token]` (RSVP), bloc de recherche sur le site public | ✅ |
| 9 | **Studio IA** `/manager/[weddingId]/ai-studio` : vue scindée chat streamé (SSE, tokens réels) + aperçu live (site public / invitation), 6 outils agent, emails **Resend** (Or & Noir), préparation VPS (Dockerfile, PM2, Nginx) | ✅ |
| 10 | **Organisation & Pilotage** : plan de table interactif (tables, capacité, remplissage, déplacement des invités), import/export CSV d'invités (prévisualisation + déduplication), statistiques RSVP (taux de réponse, régimes alimentaires), suppression d'invité | ✅ |

## Architecture

### Isolation multi-tenant

SQLite ne supporte pas Row Level Security : l'équivalent applicatif des *policies RLS* de
Supabase est concentré dans un point unique — `src/lib/tenancy.ts`. **Toute** route API qui
lit ou écrit des données métier doit passer par `assertWeddingRead` / `assertWeddingWrite`
avant la requête Prisma. Les invités répondent quant à eux via un `guest_token` UUID
(`Guest.guestToken`, sans compte), valié contre le couple `(wedding.slug, guest.token)`.

```
Utilisateur ──▶ Session cookie (httpOnly, révocable) ──▶ wedding_members ──▶ tenant
Invité     ──▶ /m/{slug}/invitation/{token} (public)  ──▶ Guest unique    ──▶ RSVP
Public     ──▶ /m/{slug} (publié + actif uniquement)   ──▶ Vue publique minimale
```

### Site public `/m/[slug]` (Phase 4)

Le site vitrine d'un mariage est un **Server Component pur** : HTML streaming,
~0 JS avant hydratation (seuls le compte à rebours et la visionneuse sont des
composants clients). Un mariage brouillon ou suspendu répond **404** — aucune
fuite d'existence — et `force-dynamic` garantit qu'une suspension Super Admin
est effective immédiatement.

- **Performance (LCP < 1 s visé)** : couverture Hero en `next/image` `priority`
  avec `sizes="100vw"` (préchargée), images re-découpées WebP/AVIF par
  l'optimiseur selon la densité d'écran, polices self-hostées, thème en CSS pur.
- **Minimisation des données** : la vue publique (`src/lib/public-view.ts`)
  n'expose jamais `ownerId`, `status`, `suspendedAt`, tokens ou invités.
- **Iframe carte sécurisée** : seules les URL Google Maps (`/maps/embed` ou
  `output=embed` construit depuis le lieu) sont iframe-ables ; toute autre
  `mapUrl` devient un simple lien externe (anti-clickjacking).
- **Galerie Masonry** : colonnes CSS + ratios naturels portés par les
  dimensions stockées à l'upload (zéro CLS), visionneuse clavier (← →).

### Portail d'invitation `/m/[slug]/invitation/[token]` (Phase 5)

L'invitation personnelle d'un invité vit désormais **sous le site public** :
le token UUID est résolu **ensemble** avec le slug du mariage, qui doit être
publié et non suspendu (`getGuestBySlugAndToken`). Un mariage suspendu par le
Super Admin ferme donc instantanément toutes ses invitations. Un lien invalide
(token inconnu, mariage dépublié, token d'un autre mariage) répond **404** avec
un écran dédié — aucune fuite d'existence. L'ancien chemin
`/invitation/[slug]/[token]` est redirigé en **301** : les liens déjà partagés
continuent de fonctionner.

**Recherche d'invitation (`findGuestByName`)** : les invités qui ont perdu leur
lien saisissent leur nom dans le bloc « Trouvez votre invitation » du site
public. La correspondance est insensible à la casse et aux accents
(normalisation NFD), l'API est en `POST` (noms jamais dans les URL ni les
logs), rate-limitée strictement par IP (6/min) et ne renvoie que le nom +
l'URL d'invitation — jamais d'email, de statut RSVP ou de numéro de table.

### Plan de table & import/export (Phase 10)

Nouvel onglet « Plan de table » de l'Espace Gestionnaire :

- **Modèle `WeddingTable`** : numéro unique par mariage (`@@unique([weddingId, number])`),
  libellé, capacité (1–30), ordre d'affichage. `Guest.tableNumber` référence
  **logiquement** le numéro (pas de FK : un invité peut rester non placé) — la
  contrainte est vérifiée applicativement dans la route PATCH d'invité et la
  suppression d'une table **libère ses invités en transaction** (jamais les autres).
- **UI** : cartes de tables avec barre de remplissage or (alerte de dépassement),
  déplacement des invités par sélecteur (placé ↔ non placé), panneau latéral des
  invités restants, invitation déclinée grisée (pas besoin de place).
- **Import CSV** : fichier analysé côté client (séparateur `,`/`;` auto, en-têtes
  reconnus : nom, email, table, régime), prévisualisation avec drapeaux
  « doublon » / « table inconnue » (exclue), revalidation stricte côté serveur
  (`importGuestsSchema`, 200 max) + déduplication défensive par nom normalisé
  (`normalizeName` — accents, casse, espaces).
- **Export CSV** : `GET /api/weddings/[id]/guests/export` — fichier
  `invites-{slug}.csv` (séparateur `;`, BOM UTF-8 Excel FR) : nom, email, RSVP,
  table, régime, lien d'invitation personnel, dates. Protégé par la session
  (`assertWeddingRead`) — jamais public.
- **Statistiques RSVP** : taux de réponse (barre de progression), répartition
  confirmés / peut-être / en attente / déclinés, note traiteur (régimes
  alimentaires listés par invité), suppression d'invité avec confirmation.

### Studio IA — `/manager/[weddingId]/ai-studio` (Phase 9 / Génération 3)

Le cœur créatif de la plateforme : une **vue scindée** avec la conversation
agent à gauche et l'aperçu live à droite.

- **Streaming réel** : `POST /api/chat` est un Route Handler **Node.js**
  (aucune dépendance Edge) qui diffuse le protocole SSE
  `message → stage → tool → token* → snapshot → done`. Les tokens du modèle
  arrivent un à un (curseur clignotant, indicateur « L'IA rédige… »).
- **Aperçu live instantané** : chaque événement `snapshot` incrémente une
  `previewVersion` ; les iframes (site public `/m/{slug}` ou invitation
  `srcDoc` sandboxée) sont re-montées via `key` + `router.refresh()`.
- **6 outils serveur** : `updateWeddingTheme`, `updateWeddingText` (textes
  d'invitation + notes de programme), `createInvitation`, `addGuestsBulk`,
  `sendInvitationEmails`, `getWeddingStats` — tous exécutés dans le périmètre
  du tenant vérifié par `assertWeddingWrite` (le weddingId est imposé par le
  serveur, jamais pris depuis le modèle).
- **Emails Resend** : template HTML « email-client safe » Or & Noir avec un
  bouton « Voir mon invitation » pointant vers le lien ABSOLU du portail
  personnel (`/m/{slug}/invitation/{token}`). Sans `RESEND_API_KEY`, la
  campagne passe en **mode simulation** (tracée en base, rien n'est délivré).
- **Prêt VPS** : `output: standalone` (déjà actif), `Dockerfile` multi-stage,
  `ecosystem.config.js` (PM2), `.env.example`, guide complet
  [`docs/DEPLOY-VPS.md`](docs/DEPLOY-VPS.md) (PostgreSQL, Nginx avec
  `proxy_buffering off` pour le SSE, volume `uploads/`).
- L'ancien studio (`/dashboard/[id]/studio`) redirige vers la nouvelle URL.

### Assistant IA (outils)

Le chat du Studio s'appuie sur `z-ai-web-dev-sdk` (côté serveur uniquement, streaming natif
décodé des trames SSE OpenAI-compatibles) et expose six outils : `updateWeddingTheme`,
`updateWeddingText`, `createInvitation`, `addGuestsBulk`, `sendInvitationEmails`,
`getWeddingStats`. Chaque tool-call est persisté (`AiMessage`), `revalidatePath` invalide
les pages publiques concernées, et le snapshot du tenant est diffusé au client en fin de tour.

### Temps réel

Un micro-service Socket.IO dédié (`mini-services/realtime-service`, port 3003) diffuse les
événements `rsvp:update` et `invitation:update`. Le modèle de salons est **à capacité** :

- `wedding:{id}` — dashboard uniquement. Le `weddingId` n'apparaît jamais sur une page
  publique, seuls les membres authentifiés peuvent le rejoindre ;
- `guest:{token}` — portail d'un seul invité. Le token UUID personnel (dans l'URL) est la
  capacité d'accès : un invité ne reçoit jamais les données d'autres invités.

Les payloads diffusés sont minimaux : ni email, ni `guestToken`, ni données d'autres
invités. Le dashboard réagit en direct quand un invité répond ; le portail se rafraîchit
si l'invitation est régénérée pendant la consultation.

## Stack technique

- **Framework** : Next.js 16 (App Router, Server Components par défaut, Route Handlers)
- **Langage** : TypeScript 5 strict
- **UI** : Tailwind CSS 4 (`@theme inline`), shadcn/ui, Framer Motion 12 (`prefers-reduced-motion` respecté)
- **Données** : Prisma 6 + SQLite (PostgreSQL sur VPS — voir `docs/DEPLOY-VPS.md`)
- **IA** : z-ai-web-dev-sdk (backend uniquement, streaming SSE)
- **Emails** : Resend (mode simulation sans clé)
- **Déploiement** : VPS Node 20 + PM2 + Nginx, ou Docker (`output: standalone`)
- **Temps réel** : Socket.IO (micro-service indépendant)
- **Polices** : Cinzel · Inter · Montserrat via `next/font`

## Démarrage

```bash
# 1. Dépendances
bun install

# 2. Variables d'environnement
echo 'DATABASE_URL="file:./db/custom.db"' > .env

# 3. Schéma de base de données
bun run db:push

# 4. Développement (deux processus)
bun run dev                                         # Next.js :3000 (terminal 1)
cd mini-services/realtime-service && bun run dev    # Socket.IO :3003 (terminal 2)

# 5. Qualité
bun run lint
bunx tsc --noEmit
bun run test                                      # Vitest — smoke + isolation multi-tenant
```

## Tests

La suite Vitest (`bun run test`) est exécutée en CI (job `test`) :

| Suite | Périmètre |
| ----- | --------- |
| `tests/smoke.test.ts` | Imports du graph de modules complet (tenancy → auth → db → Prisma) + invariants purs |
| `tests/tenancy/` | **4 cas d'isolation multi-tenant** : accès tenant (403 cross-tenant, bypass super_admin), hiérarchie des rôles (observer exclu des écritures), portail public (brouillon/suspendu invisibles), tokens d'invitation (anti-énumération inter-tenants) |
| `tests/csrf/` | 17 cas : POST sans token refusé, token invalide/expiré, GET exempté |
| `tests/storage/` | 14 cas de non-régression : providers Local/S3, factory, routes media |
| `tests/tables/` | **28 cas plan de table (Phase 10)** : isolation cross-tenant (403, résolution `(id, weddingId)`), unicité `(weddingId, number)` (P2002), numéro auto = max+1, DELETE en transaction libère SEULEMENT les invités de la table, garde `tableNumber` inconnue, déduplication import par `normalizeName`, bornes des schémas Zod, portée tenant de l'export CSV |

Les suites d'isolation s'exécutent sur une base SQLite dédiée créée par `tests/setup.ts`
(schéma identique au miroir de production, données recréées par test).

## Structure du projet

```
src/
├── app/
│   ├── api/                    # Route Handlers (auth, weddings, guests, chat, RSVP public, media)
│   ├── m/[slug]/               # SITE PUBLIC d'un mariage (hero, programme, carte, galerie)
│   │   └── invitation/[token]/ # Invitation personnelle + RSVP (boundary 404 dédiée)
│   ├── dashboard/              # Espace Gestionnaire protégé (studio par mariage)
│   └── admin/                  # Back-office Super Admin
├── components/
│   ├── ae/                     # Design system AE (Button, Card, Badge, Reveal…)
│   ├── public/                 # Hero, Countdown, Timeline, Map, Masonry, WhatsApp FAB
│   ├── admin/                  # Shell, liste globale, délégation gestionnaire
│   ├── manager/                # Paramètres, galerie, programme, publication
│   ├── dashboard/              # Sidebar, chat IA, invités, thème, preview
│   └── invitation/             # Enveloppe animée, formulaire RSVP
├── lib/                        # tenancy, auth, public-view, ai-tools, validators, theme
└── stores/                     # Zustand (session)
prisma/schema.prisma            # Modèle multi-tenant (User, Wedding, Guest, Media, ProgramEvent…)
mini-services/realtime-service  # Socket.IO — diffusion RSVP / invitation
```

## Sécurité

- Mots de passe : scrypt **asynchrone** (event loop non bloqué) + sel aléatoire,
  comparaison en temps constant.
- Sessions en base (révocables, purge des expirées) exposées par cookie `httpOnly`,
  `SameSite=Lax`.
- Aucun `passwordHash` ni token sensible n'est sérialisé vers le client.
- Limitation de débit sur les endpoints sensibles (auth, chat IA, RSVP public,
  recherche d'invitation — 6/min par IP, l'oracle nom → lien est le plus contraint).
- Isolation multi-tenant : `assertWeddingRead` / `assertWeddingWrite` avant chaque requête
  Prisma ; création de mariage atomique (transaction) pour éviter les tenants orphelins.
- Portail d'invitation : token UUID vérifié **conjointement** avec le slug du mariage
  publié et actif (`getGuestBySlugAndToken`) — anti-énumération inter-tenants, 404
  strict (aucune fuite d'existence), longueur minimale de 2 caractères côté recherche.
- Contenu HTML d'invitation généré uniquement par un moteur de gabarit échappé
  (`src/lib/invitation-template.ts`) et rendu dans une iframe `sandbox=""` (sans script).
- Site public `/m/[slug]` : vue de données minimale (aucune donnée sensible
  sérialisée), carte limitée aux iframes Google Maps officielles, 404 stricte
  sur brouillon/suspendu (aucune fuite d'existence), images servies avec une
  politique de visibilité (`/api/media/{id}` : publié OU membre du tenant).
- Événements temps réel : salons à capacité + payloads minimaux (voir « Temps réel »).
- Garde de type : `tsc --noEmit` sans erreur et `ignoreBuildErrors: false` — le build
  échoue sur toute régression de typage.

## Licence

© AE Weddings — Tous droits réservés. Code propriétaire, diffusion interdite sans accord écrit.
