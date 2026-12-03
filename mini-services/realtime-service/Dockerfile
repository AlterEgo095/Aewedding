# ============================================================================
# AE WEDDINGS — Mini-service temps réel (Socket.IO, port 3003)
#
# Build : Bun compile le TypeScript vers du JavaScript Node cible, puis le
# RUNTIME est Node.js 22 pur (cohérence avec la règle « runtime Node » du VPS).
# socket.io est pur JS : le bundle est autonome (aucun module natif).
# ============================================================================

# ── Build TS → JS (bundle autonome) ─────────────────────────────────────────
FROM oven/bun:1 AS builder
WORKDIR /srv
COPY index.ts ./
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
RUN bun build ./index.ts --outfile ./dist/index.js --target=node

# ── Runtime Node ─────────────────────────────────────────────────────────────
FROM node:22-alpine AS runner
WORKDIR /srv
COPY --from=builder /srv/dist/index.js ./index.js
USER node
EXPOSE 3003
# Endpoint de polling engine.io = sonde HTTP valide pour Socket.IO
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --spider -q "http://127.0.0.1:3003/?EIO=4&transport=polling" || exit 1
CMD ["node", "index.js"]
