# Déploiement VPS — AE Weddings (Next.js 16 + Prisma, sans Vercel)

Ce guide couvre le déploiement sur un VPS classique (Ubuntu/Debian) :
**Node.js + PM2 + Nginx en reverse proxy**, base **PostgreSQL** locale,
emails via **Resend** (API externe), médias sur le **disque du VPS**.

> La sortie Next.js est déjà en `output: "standalone"` (`next.config.ts`) :
> le serveur de production est `.next/standalone/server.js`, sans dépendance
> Edge. Le streaming SSE de `/api/chat` fonctionne nativement sur Node.

---

## 1. Prérequis VPS

```bash
# Node 20+ et Bun (build), PostgreSQL, Nginx, PM2
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt install -y nodejs
curl -fsSL https://bun.sh/install | bash
sudo apt install -y nginx postgresql
sudo npm i -g pm2
```

## 2. Base de données — migration SQLite → PostgreSQL

Le schéma Prisma est en snake_case (`@@map`) : les noms de tables/colonnes
sont déjà SQL-friendly, la bascule est minimale.

1. Dans `prisma/schema.prisma` :

```prisma
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
```

2. Créer la base :

```bash
sudo -u postgres psql <<'SQL'
CREATE USER ae_user WITH PASSWORD 'mot_de_passe_fort';
CREATE DATABASE ae_weddings OWNER ae_user;
SQL
```

3. `.env` : `DATABASE_URL="postgresql://ae_user:mot_de_passe@localhost:5432/ae_weddings"`

4. Appliquer le schéma et générer le client :

```bash
bunx prisma db push      # ou bun run db:migrate (historique de migrations)
bunx prisma generate
```

## 3. Build & lancement (PM2)

```bash
bun install --frozen-lockfile
bun run build            # build standalone + copie static/public
mkdir -p logs uploads db
pm2 start ecosystem.config.js
pm2 save && pm2 startup  # redémarrage automatique au reboot
```

Variables de production (`.env` ou `pm2 start ecosystem.config.js --update-env`) :

| Variable             | Rôle                                                     |
| -------------------- | -------------------------------------------------------- |
| `DATABASE_URL`       | Connexion PostgreSQL                                      |
| `NEXT_PUBLIC_APP_URL`| URL canonique — liens ABSOLUS des emails d'invitation     |
| `RESEND_API_KEY`     | Envoi réel des invitations (sinon mode simulation)        |
| `RESEND_FROM`        | Expéditeur (domaine vérifié chez Resend)                  |

## 4. Nginx en reverse proxy (port 3000)

`/etc/nginx/sites-available/ae-weddings` :

```nginx
server {
    listen 80;
    server_name votre-domaine.fr www.votre-domaine.fr;

    client_max_body_size 25M;          # uploads galerie (WebP via sharp)

    # — Streaming SSE de l'agent IA (/api/chat) — CRUCIAL :
    # désactiver le buffering, sinon les tokens arrivent par paquets.
    location /api/chat {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 3600s;
        chunked_transfer_encoding on;
    }

    # — Temps réel Socket.IO (RSVP / invitations live) —
    location /socket.io {
        proxy_pass http://127.0.0.1:3003;   # mini-service socket.io
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_read_timeout 3600s;
    }

    # — Reste de l'application —
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/ae-weddings /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d votre-domaine.fr   # HTTPS (optionnel mais recommandé)
```

## 5. Médias : stockage disque local

Les images uploadées sont converties en WebP (sharp) puis écrites dans
`uploads/{weddingId}/` **hors de `public/`** et servies par la route
`/api/media/[mediaId]` (aucun chemin disque exposé). Sur VPS :

- garder le dossier `uploads/` sur un volume persistant ;
- en Docker : monter un volume `-v ae_uploads:/app/uploads` (voir Dockerfile) ;
- sauvegarde : `uploads/` + base de données (`pg_dump ae_weddings`).

## 6. Alternative Docker

```bash
docker build -t ae-weddings .
docker run -d --name ae-weddings -p 3000:3000 \
  -v ae_uploads:/app/uploads \
  -e DATABASE_URL="postgresql://ae_user:mot_de_passe@10.0.0.1:5432/ae_weddings" \
  -e NEXT_PUBLIC_APP_URL="https://votre-domaine.fr" \
  -e RESEND_API_KEY="re_..." \
  --restart unless-stopped ae-weddings
```

(Nginx reste identique ; remplacer `127.0.0.1:3000` si le conteneur écoute
sur un réseau Docker dédié.)

## 7. Checklist post-déploiement

- [ ] `POST /api/chat` streame en direct (test Studio IA, tokens visibles)
- [ ] Publication d'un mariage → `/m/{slug}` accessible publiquement
- [ ] RSVP invité via lien email (couple slug+token revalidé serveur)
- [ ] Emails réels reçus (bouton « Voir mon invitation » → lien absolu OK)
- [ ] `pm2 startup` actif (survit au reboot) + `pm2 monit`
- [ ] Sauvegardes programmées : `pg_dump` + dossier `uploads/`
