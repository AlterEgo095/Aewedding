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
| `bun run build`              | Build production (output standalone)                         |
| `bun run db:push`            | Schéma → base SQLite locale (miroir)                         |
| `bun run db:sync-sqlite`     | Régénère `schema.sqlite.prisma` depuis le canonique          |
| `bun run db:migrate`         | Migration PostgreSQL (dev)                                   |
| `bun run db:migrate:deploy`  | Applique les migrations PostgreSQL (production)              |
| `bun run db:migrate:from-sqlite` | Import des données SQLite → PostgreSQL                   |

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
