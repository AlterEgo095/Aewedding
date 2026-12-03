# ============================================================================
# AE WEDDINGS — Image de production (multi-stage)
#
# CIBLES :
#   · migrator : image légère Node + CLI Prisma — `prisma migrate deploy`
#                sur la base PostgreSQL (service `migrate` du compose).
#   · runner   : serveur Next.js STANDALONE sous Node.js 22 (runtime Node pur,
#                zéro dépendance Edge/Vercel — exigence VPS).
#
# Le build utilise Bun UNIQUEMENT comme gestionnaire de paquets/outillage
# (lockfile du projet) ; le RUNTIME est Node.js. La sortie standalone est
# produite par `bun run build` (next build + copie static/public).
# NOTE : garder la version prisma ci-dessous alignée avec package.json.
# ============================================================================

# ── 1) Dépendances (lockfile Bun) ───────────────────────────────────────────
FROM oven/bun:1 AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# ── 2) Build Next.js (client Prisma PostgreSQL + standalone) ────────────────
FROM oven/bun:1 AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
# Schéma CANONIQUE (PostgreSQL) : le client embarqué dans l'image cible la prod.
COPY prisma ./prisma
RUN bunx prisma generate
COPY . .
# `bun run build` = next build + copie de .next/static et public dans standalone
RUN bun run build

# ── 3) Migrateur (one-shot, lancé avant l'app par docker-compose) ───────────
FROM node:22-alpine AS migrator
WORKDIR /app
# Version alignée avec package.json (^6.11.1 → 6.19.2 à date)
RUN npm i -g prisma@6.19.2
# Schéma canonique + migrations + migration_lock.toml (dans prisma/migrations/)
COPY prisma/ ./prisma/
CMD ["prisma", "migrate", "deploy"]

# ── 4) Runner de production (Node.js pur) ───────────────────────────────────
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# Sortie standalone (server.js + node_modules tracés par Next)
COPY --from=builder /app/.next/standalone ./
# Copie explicite de public/ (aussi déjà présente dans standalone via le
# script build) — protège contre une évolution du script.
COPY --from=builder /app/public ./public
# Filets de sécurité Prisma : si la trace standalone n'embarquait pas le
# moteur (selon versions), on force la présence du client généré.
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma

# Médias : dossier persistant monté en volume (uploads/{weddingId}/*.webp,
# servis par /api/media/[mediaId] — aucun chemin disque exposé).
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads
VOLUME ["/app/uploads"]

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget --spider -q http://127.0.0.1:3000/ || exit 1
CMD ["node", "server.js"]
