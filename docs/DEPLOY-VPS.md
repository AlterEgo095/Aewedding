# Déploiement VPS — AE Weddings (Next.js 16 + PostgreSQL, sans Vercel)

Ce guide couvre le déploiement sur un VPS classique (Ubuntu/Debian), selon
**deux voies équivalentes** :

- **Voie A — Docker Compose** (recommandée) : `docker-compose.yml` à la racine
  orchestre PostgreSQL, migrations, app Next.js standalone (Node 22), realtime
  Socket.IO, Nginx reverse proxy et Certbot.
- **Voie B — PM2 + Nginx natifs** : pour un VPS sans Docker.

> **PostgreSQL est le fournisseur CANONIQUE** depuis la Phase 6.5
> (`prisma/schema.prisma` = postgresql, historique de migrations dans
> `prisma/migrations/`, base initiale `20251203000000_init_postgres`).
> Le développement local/sandbox utilise le miroir SQLite
> `prisma/schema.sqlite.prisma` — ne jamais le déployer.
> La sortie Next.js reste `output: "standalone"` (`next.config.ts`) : serveur
> Node pur, zéro dépendance Edge ; le SSE de `/api/chat` fonctionne nativement.

---

## 1. Prérequis VPS

```bash
# Voie A : Docker + Compose v2 uniquement
curl -fsSL https://get.docker.com | sh

# Voie B : Node 20+, Bun (build), PostgreSQL, Nginx, PM2
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt install -y nodejs
curl -fsSL https://bun.sh/install | bash
sudo apt install -y nginx postgresql
sudo npm i -g pm2
```

## 2. Configuration

```bash
git clone https://github.com/AlterEgo095/Aewedding.git /opt/ae-weddings
cd /opt/ae-weddings
cp .env.example .env
```

Renseigner au minimum dans `.env` :

| Variable           | Rôle                                                                     |
| ------------------ | ------------------------------------------------------------------------ |
| `POSTGRES_PASSWORD`| REQUIS (Docker) — mot de passe fort de la base                           |
| `DOMAIN`           | REQUIS (Docker) — domaine public (Nginx/Certbot)                         |
| `DATABASE_URL`     | Voie B : `postgresql://ae_user:***@localhost:5432/ae_weddings`           |
| `NEXT_PUBLIC_APP_URL` | URL canonique — liens ABSOLUS des emails `/m/{slug}/invitation/{token}` |
| `RESEND_API_KEY`   | Envoi réel des invitations (sinon mode simulation)                        |
| `RESEND_FROM`      | Expéditeur (domaine vérifié chez Resend)                                 |
| `NEXT_PUBLIC_REALTIME_URL` | Optionnel — défaut prod `/socket.io` (Nginx proxifie vers realtime:3003). Ne définir que hors Nginx (sandbox : `/?XTransformPort=3003`) |

---

## VOIE A — Docker Compose (recommandée)

### 3A. Émission du certificat AVANT le premier démarrage

Le bloc HTTPS de Nginx exige les certificats : on émet le premier certificat
en mode `standalone` (Certbot occupe le port 80, Nginx pas encore lancé).
`--keep` rend la commande idempotente aux redéploiements.

```bash
cd /opt/ae-weddings
docker compose run --rm --entrypoint \
  "certbot certonly --standalone -d $DOMAIN -m admin@votre-domaine.fr --agree-tos --no-eff-email --keep" certbot
```

### 4A. Lancement complet

```bash
docker compose up -d --build
```

Ordre garanti par le compose : `db` (healthcheck `pg_isready`) → `migrate`
(one-shot `prisma migrate deploy`) → `app` (Next standalone, port 3000 interne)
+ `realtime` (Socket.IO, port 3003 interne) → `nginx` (80/443 publics).
La base n'est exposée **qu'en localhost** (`127.0.0.1:5432`) : pour la lecture
distante, passer par SSH. Les médias vivent dans le volume `uploads_data`
(`uploads/{weddingId}/`, servis par `/api/media/[mediaId]` — aucun chemin
disque exposé).

Vérifications :

```bash
docker compose ps                 # tous les services healthy (sauf migrate: Exit 0)
docker compose logs -f app        # "Ready" sans erreur Prisma
curl -I https://$DOMAIN           # 200/301
```

### 5A. Migration des DONNÉES SQLite → PostgreSQL (première installation)

Si vous venez d'un environnement de développement SQLite (données existantes),
le script transfère utilisateurs, mariages, invités, médias, RSVP et historique
IA **en préservant tous les IDs** (liens tokenisés et slugs restent valides).

```bash
# 1) Copier le snapshot SQLite depuis l'ancien environnement :
scp ancien-serveur:/chemin/db/custom.db ./db/custom.db

# 2) Sur le VPS (PostgreSQL démarré par le compose, migrations appliquées) :
DATABASE_URL="postgresql://$(grep POSTGRES_USER .env | cut -d'"' -f2):$(grep POSTGRES_PASSWORD .env | cut -d'"' -f2)@127.0.0.1:5432/$(grep POSTGRES_DB .env | cut -d'"' -f2)" \
  bun run db:migrate:from-sqlite

# Répétables / sûrs :
#   --dry-run     : lecture seule, compte les lignes source
#   --force       : upsert par-dessus une cible non vide (idempotent)
bun run db:migrate:from-sqlite -- --dry-run
```

Le script affiche un tableau source → cible par table ; tout écart est signalé.
Sans données à migrer (base neuve) : créer le super admin avec
`bun prisma/seed.ts` puis `docker compose up -d --build app`.

### 6A. Maintenance

```bash
docker compose pull && docker compose up -d --build   # mise à jour
docker compose exec db pg_dump -U ae_user ae_weddings > backup_$(date +%F).sql
docker compose run --rm --entrypoint "certbot renew" certbot           # test renewal
# Certbot renouvelle seul toutes les 12 h (webroot) ; Nginx reload toutes les 6 h.
```

---

## VOIE B — PM2 + Nginx natifs

### 3B. Base de données

```bash
sudo -u postgres psql <<'SQL'
CREATE USER ae_user WITH PASSWORD 'mot_de_passe_fort';
CREATE DATABASE ae_weddings OWNER ae_user;
SQL
# .env : DATABASE_URL="postgresql://ae_user:mot_de_passe@localhost:5432/ae_weddings"
```

### 4B. Schéma, données et build

```bash
bun install --frozen-lockfile
bun run db:migrate:deploy     # historique PostgreSQL commité dans prisma/migrations/
bun run db:generate           # client PostgreSQL (schéma canonique)

# Données depuis SQLite (cf. §5A) ou seed initial :
bun run db:migrate:from-sqlite -- --sqlite-url file:/chemin/custom.db
bun prisma/seed.ts            # super admin (base neuve)

bun run build                 # standalone + copie static/public
mkdir -p logs uploads db
pm2 start ecosystem.config.js
pm2 save && pm2 startup       # survit au reboot
```

> NB : `bunx prisma validate` (schéma PostgreSQL) exige une URL
> `postgresql://…` dans `DATABASE_URL` — normale en production, le `.env` de
> dev local pointant vers le fichier SQLite.

### 5B. Nginx en reverse proxy (port 3000)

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
        proxy_pass http://127.0.0.1:3003;   # mini-service realtime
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
sudo certbot --nginx -d votre-domaine.fr   # HTTPS (recommandé)
```

### 6B. Médias & sauvegardes

- garder le dossier `uploads/` sur un volume persistant ;
- sauvegarde : `uploads/` + `pg_dump ae_weddings` (cron).

---

## 7. ⚠️ Point d'adaptation connu — URL Socket.IO en production

Le client Socket.IO est câblé pour la **passerelle de développement**
(`io("/?XTransformPort=3003")` dans
`src/components/invitation/invitation-experience.tsx` et
`src/components/manager/ai-studio/ai-studio.tsx`). En production VPS, la
connexion doit passer par Nginx : `io("/socket.io")` (route déjà proxyfiée
ci-dessus et dans le compose). Adaptation à appliquer dans une prochaine
étape d'infrastructure (rendre cette URL configurable via
`NEXT_PUBLIC_SOCKET_URL`) — NE PAS déployer le realtime en prod avant.

## 8. Checklist post-déploiement

- [ ] `docker compose ps` : tous les services healthy ; `migrate` Exit 0
- [ ] Données migrées : `docker compose exec db psql -U ae_user ae_weddings -c "SELECT count(*) FROM guests;"`
- [ ] `POST /api/chat` streame en direct (test Studio IA, tokens visibles)
- [ ] Publication d'un mariage → `/m/{slug}` accessible publiquement
- [ ] RSVP invité via lien email (couple slug+token revalidé serveur)
- [ ] Emails réels reçus (bouton « Voir mon invitation » → lien absolu OK)
- [ ] Voie B : `pm2 startup` actif (survit au reboot) + `pm2 monit`
- [ ] Sauvegardes programmées : `pg_dump` + dossier `uploads/`
- [ ] Point §7 traité si le temps réel est requis dès le jour 1
