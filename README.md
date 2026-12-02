<div align="center">

# AE Weddings

**Plateforme SaaS multi-tenant de création de mariages assistée par IA**

Design *Royal Tech* — Or & Noir · Glassmorphism · Typographie Cinzel

![AE Weddings — Hero](public/images/hero-ambient.png)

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
| 4 | Portail invité `/invitation/[slug]/[token]`, enveloppe animée, RSVP temps réel (Socket.IO) | ✅ |
| 5 | **Back-office Super Admin** : liste globale des mariages, création + délégation à un gestionnaire, modération (suspendre / reprendre la main) | ✅ |
| 6 | **Espace Gestionnaire** : paramètres du mariage (date, lieu, carte, WhatsApp), galerie photos (upload WebP via sharp), programme de la journée, bouton *Publier* (`/m/[slug]`) | ✅ |
| 7 | **Site public** `/m/[slug]` : hero + compte à rebours, galerie masonry, timeline, carte, bouton WhatsApp flottant | ⏳ |
| 8 | **Recherche d'invitation** : `findGuestByName` + RSVP `/m/[slug]/invitation/[token]` | ⏳ |

## Architecture

### Isolation multi-tenant

SQLite ne supporte pas Row Level Security : l'équivalent applicatif des *policies RLS* de
Supabase est concentré dans un point unique — `src/lib/tenancy.ts`. **Toute** route API qui
lit ou écrit des données métier doit passer par `assertWeddingRead` / `assertWeddingWrite`
avant la requête Prisma. Les invités répondent quant à eux via un `guest_token` UUID
(`Guest.guestToken`, sans compte), valié contre le couple `(wedding.slug, guest.token)`.

```
Utilisateur ──▶ Session cookie (httpOnly, révocable) ──▶ wedding_members ──▶ tenant
Invité     ──▶ /invitation/{slug}/{token} (public)     ──▶ Guest unique    ──▶ RSVP
```

### Assistant IA (outils)

Le chat du dashboard s'appuie sur `z-ai-web-dev-sdk` (côté serveur uniquement) et expose
quatre outils : `updateWeddingTheme`, `createInvitation`, `addGuestsBulk`, `sendEmails`.
Chaque tool-call est persisté (`AiMessage`) et le snapshot du tenant est renvoyé au client
après chaque tour de conversation.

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
- **Données** : Prisma 6 + SQLite
- **IA** : z-ai-web-dev-sdk (backend uniquement)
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
```

## Structure du projet

```
src/
├── app/
│   ├── api/                    # Route Handlers (auth, weddings, guests, chat, RSVP public)
│   ├── dashboard/              # Dashboard protégé (layout + workspace par mariage)
│   └── invitation/[slug]/[token]/  # Portail invité public
├── components/
│   ├── ae/                     # Design system AE (Button, Card, Badge, Reveal…)
│   ├── dashboard/              # Sidebar, chat IA, invités, thème, preview
│   └── invitation/             # Enveloppe animée, formulaire RSVP
├── lib/                        # tenancy, auth, ai-tools, validators, invitation-template
└── stores/                     # Zustand (session)
prisma/schema.prisma            # Modèle multi-tenant (User, Wedding, Guest, Invitation…)
mini-services/realtime-service  # Socket.IO — diffusion RSVP / invitation
```

## Sécurité

- Mots de passe : scrypt **asynchrone** (event loop non bloqué) + sel aléatoire,
  comparaison en temps constant.
- Sessions en base (révocables, purge des expirées) exposées par cookie `httpOnly`,
  `SameSite=Lax`.
- Aucun `passwordHash` ni token sensible n'est sérialisé vers le client.
- Limitation de débit sur les endpoints sensibles (auth, chat IA, RSVP public).
- Isolation multi-tenant : `assertWeddingRead` / `assertWeddingWrite` avant chaque requête
  Prisma ; création de mariage atomique (transaction) pour éviter les tenants orphelins.
- Contenu HTML d'invitation généré uniquement par un moteur de gabarit échappé
  (`src/lib/invitation-template.ts`) et rendu dans une iframe `sandbox=""` (sans script).
- Événements temps réel : salons à capacité + payloads minimaux (voir « Temps réel »).
- Garde de type : `tsc --noEmit` sans erreur et `ignoreBuildErrors: false` — le build
  échoue sur toute régression de typage.

## Licence

© AE Weddings — Tous droits réservés. Code propriétaire, diffusion interdite sans accord écrit.
