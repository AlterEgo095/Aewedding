# ============================================================================
# AE WEDDINGS — Image de production (VPS, pas de Vercel)
#
# Multi-stage : dépendances + build via Bun (rapide), exécution sur Node 20
# avec la sortie STANDALONE de Next.js (server.js auto-suffisant).
#
# Construire :  docker build -t ae-weddings .
# Lancer    :  docker run -d --name ae-weddings -p 3000:3000 \
#               -v ae_uploads:/app/uploads \
#               -e DATABASE_URL="file:/app/db/prod.db" \
#               -e NEXT_PUBLIC_APP_URL="https://votre-domaine.fr" \
#               -e RESEND_API_KEY="re_..." \
#               ae-weddings
# ============================================================================

# ---- Étape 1 : dépendances -------------------------------------------------
FROM oven/bun:1 AS deps
WORKDIR /app
COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile

# ---- Étape 2 : build --------------------------------------------------------
FROM oven/bun:1 AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Client Prisma généré pour la cible d'exécution, puis build standalone
# (le script "build" copie .next/static et public dans .next/standalone).
RUN bunx prisma generate && bun run build

# ---- Étape 3 : runtime -------------------------------------------------------
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# Utilisateur non privilégié (bonne pratique VPS).
RUN addgroup -S ae && adduser -S ae -G ae

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/public ./public
# Schéma Prisma : nécessaire aux commandes de migration sur le volume.
COPY --from=builder /app/prisma ./prisma

# Volume des médias uploadés (hors bundle) + dossier SQLite si applicable.
RUN mkdir -p /app/uploads /app/db && chown -R ae:ae /app/uploads /app/db
USER ae

EXPOSE 3000
CMD ["node", "server.js"]
