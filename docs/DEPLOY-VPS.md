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
disque exposé ; options de stockage : §7).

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

### 5A-bis. Regroupement des invités en foyers (Phase 7.5)

Depuis la Phase 7.5, les invités peuvent être regroupés en **foyers**
(Household : invitations par foyer, RSVP agrégé, placement à table collectif).
Les invités créés avant cette phase n'ont pas de foyer — le script de migration
de données les regroupe par **nom de famille** (dernier mot du nom) :

- invités homonymes de famille → 1 foyer commun (ex. "Dupont") ;
- invité seul → foyer de 1 personne à son nom complet (ex. "Paul Martin") ;
- le premier invité chronologique de chaque foyer devient "principal"
  (destinataire des emails) ;
- **idempotent** : relançable sans dupliquer (seuls les invités sans foyer sont
  traités ; un nouveau invité homonyme est rattaché au foyer existant) ;
- **isolation** : le regroupement est calculé par mariage, jamais entre tenants.

```bash
# Prérequis : la migration Prisma 20261204185504_add_household_model doit être
# appliquée (docker compose : le service `migrate` le fait au démarrage).
docker compose exec app bunx prisma migrate deploy

# 1) Toujours commencer par le plan d'exécution (aucune écriture) :
docker compose exec app bun scripts/migrate-guests-to-households.ts --dry-run

# 2) Vérifier le regroupement proposé puis appliquer :
docker compose exec app bun scripts/migrate-guests-to-households.ts

# Variante PM2 (voie B) :
DATABASE_URL="postgresql://ae_user:MOT_DE_PASSE@localhost:5432/ae_weddings" \
  bun scripts/migrate-guests-to-households.ts --dry-run
DATABASE_URL="postgresql://ae_user:MOT_DE_PASSE@localhost:5432/ae_weddings" \
  bun scripts/migrate-guests-to-households.ts
```

Le script affiche, par mariage, chaque foyer proposé `[créé|existant]` avec ses
membres et l'invité marqué `*` (principal). Un foyer peut être lié à un autre
(inséparables) et ajusté depuis le dashboard gestionnaire.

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

- garder le dossier `uploads/` sur un volume persistant (ou basculer sur
  MinIO/S3 — cf. §7) ;
- sauvegarde : `uploads/` + `pg_dump ae_weddings` (cron).

---

## 7. Stockage des fichiers : local (défaut) vs MinIO/S3 (optionnel)

Les médias uploadés (galerie…) passent par une abstraction unique,
`src/lib/storage/index.ts` : l'interface `StorageProvider` expose
`upload(file, path, contentType)`, `delete(path)` et `getUrl(path)` ; la
factory `getStorageProvider()` choisit l'implémentation selon la variable
d'environnement `STORAGE_PROVIDER` — `local` (défaut) ou `s3` (MinIO
auto-hébergé, AWS ou tout stockage compatible S3). Quelle que soit l'option,
les fichiers restent servis par la route applicative
`/api/media/[mediaId]` (politique de visibilité vérifiée, aucun chemin disque
exposé au navigateur).

### 7.1 Option A — Stockage local (défaut, aucune action requise)

Les fichiers sont écrits dans `uploads/{weddingId}/{mediaId}.webp` du
conteneur `app` (`/app/uploads`). Le compose monte déjà le volume nommé
`uploads_data` — c'est la configuration par défaut, rien à faire :

```yaml
  app:
    # …
    volumes:
      - uploads_data:/app/uploads   # persistance des médias entre redéploiements

volumes:
  uploads_data:                     # déjà déclaré en fin de docker-compose.yml
```

Variante équivalente : un bind mount `./uploads:/app/uploads` (dossier du VPS)
simplifie la sauvegarde filesystem des médias (`tar` / `rsync` de `uploads/`).

> ⚠️ **Sans volume, les médias sont perdus au redéploiement.** Recréer le
> conteneur (`docker compose up -d --build`) efface son système de fichiers :
> seules les entrées `media` de la base survivraient, pointant vers des
> fichiers disparus.

### 7.2 Option B — MinIO/S3 (optionnel, bucket privé recommandé)

Pour déporter les médias vers MinIO auto-hébergé (API S3), ajouter au
`docker-compose.yml` deux services et un volume :

```yaml
  minio:
    image: minio/minio
    restart: unless-stopped
    command: server /data --console-address ":9001"
    environment:
      MINIO_ROOT_USER: ${MINIO_ROOT_USER:-aeweddings}
      # 8 caractères minimum — mot de passe fort requis :
      MINIO_ROOT_PASSWORD: ${MINIO_ROOT_PASSWORD:?MINIO_ROOT_PASSWORD requis dans .env}
    volumes:
      - minio-data:/data
    # Bound à 127.0.0.1 (comme db) : console via tunnel SSH
    # (ssh -L 9001:127.0.0.1:9001 vps) — JAMAIS exposé publiquement.
    ports:
      - "127.0.0.1:9000:9000"     # API S3
      - "127.0.0.1:9001:9001"     # Console d'administration
    healthcheck:
      test: ["CMD", "mc", "ready", "local"]
      interval: 10s
      timeout: 5s
      retries: 10

  # One-shot idempotent : crée le bucket au premier `docker compose up`.
  minio-init:
    image: minio/mc
    depends_on:
      minio:
        condition: service_healthy
    environment:
      MINIO_ROOT_USER: ${MINIO_ROOT_USER:-aeweddings}
      MINIO_ROOT_PASSWORD: ${MINIO_ROOT_PASSWORD:?MINIO_ROOT_PASSWORD requis dans .env}
    entrypoint: >
      /bin/sh -c 'mc alias set local http://minio:9000 "$$MINIO_ROOT_USER" "$$MINIO_ROOT_PASSWORD"
      && mc mb --ignore-existing local/ae-weddings-media'
    restart: "no"

volumes:
  minio-data:
```

Injecter ensuite les variables dans le service `app` (le compose ne transmet
pas le `.env` au conteneur) puis les renseigner dans le `.env` du VPS :

```yaml
  app:
    environment:
      # … variables existantes (DATABASE_URL, RESEND_API_KEY…) …
      STORAGE_PROVIDER: ${STORAGE_PROVIDER:-local}
      S3_ENDPOINT: ${S3_ENDPOINT:-}
      S3_BUCKET: ${S3_BUCKET:-}
      S3_ACCESS_KEY: ${S3_ACCESS_KEY:-}
      S3_SECRET_KEY: ${S3_SECRET_KEY:-}
```

```bash
# .env du VPS :
STORAGE_PROVIDER=s3
S3_ENDPOINT=http://minio:9000     # URL INTERNE compose (réseau Docker) — le
                                  # conteneur app ne joint PAS localhost:9000
S3_BUCKET=ae-weddings-media       # créé par minio-init (mc alias set + mc mb)
S3_ACCESS_KEY=aeweddings          # = MINIO_ROOT_USER
S3_SECRET_KEY=…                   # = MINIO_ROOT_PASSWORD
```

Points d'attention :

- **Bucket privé recommandé** : les médias restent servis par
  `/api/media/[mediaId]` (politique de visibilité applicative conservée),
  qui **redirige** vers l'URL S3 quand le provider est `s3`. Rendre le bucket
  public (`mc anonymous set download local/ae-weddings-media`) exposerait tous
  les médias sans contrôle d'accès — à éviter.
- **`S3_ENDPOINT` = URL interne compose** : le trafic serveur → MinIO ne quitte
  pas le réseau Docker. Avec un S3 managé (AWS…), pointer l'endpoint public de
  la région.
- **Exposition** : par défaut MinIO n'écoute que sur `127.0.0.1`. Si les
  navigateurs doivent résoudre directement les URLs S3 servies par redirection,
  publier l'API via un vhost Nginx dédié (`s3.votre-domaine.fr` →
  `minio:9000`) ; la console (9001) reste en tunnel SSH.
- **Création du bucket** : automatisée par `minio-init` ; à relancer à la main
  (`docker compose run --rm minio-init`) en cas de besoin.
- **Voie B (PM2)** : les mêmes variables dans le `.env` suffisent (lues par le
  process Node) — aucun service MinIO à déclarer côté PM2.

### 7.3 Récapitulatif des variables de stockage

| Variable           | Défaut  | Quand la définir                                                    |
| ------------------ | ------- | ------------------------------------------------------------------- |
| `STORAGE_PROVIDER` | `local` | Option B uniquement : `s3` (MinIO / S3 compatible)                  |
| `S3_ENDPOINT`      | —       | Option B : `http://minio:9000` (interne compose) ou endpoint managé |
| `S3_BUCKET`        | —       | Option B : `ae-weddings-media` (créé par `minio-init`)              |
| `S3_ACCESS_KEY`    | —       | Option B : `MINIO_ROOT_USER` du service `minio`                     |
| `S3_SECRET_KEY`    | —       | Option B : `MINIO_ROOT_PASSWORD` (mot de passe fort)                |

> ⚠️ **Basculer de `local` vers `s3` ne migre PAS les fichiers existants.**
> Les médias déjà enregistrés en base pointent vers `/api/media/[mediaId]`,
> qui reste fonctionnel (redirection vers l'URL S3 quand le provider est
> `s3`) — mais les anciens fichiers restent dans le volume `uploads_data`.
> Une migration manuelle serait nécessaire si voulu : copier les fichiers vers
> le bucket en conservant l'arborescence de clés
> `{weddingId}/{mediaId}.webp`.

---

## 8. ⚠️ Point d'adaptation connu — URL Socket.IO en production

Le client Socket.IO est câblé pour la **passerelle de développement**
(`io("/?XTransformPort=3003")` dans
`src/components/invitation/invitation-experience.tsx` et
`src/components/manager/ai-studio/ai-studio.tsx`). En production VPS, la
connexion doit passer par Nginx : `io("/socket.io")` (route déjà proxyfiée
ci-dessus et dans le compose). Adaptation à appliquer dans une prochaine
étape d'infrastructure (rendre cette URL configurable via
`NEXT_PUBLIC_SOCKET_URL`) — NE PAS déployer le realtime en prod avant.

## 8-bis. ⚠️ Point de surveillance — concurrence sur WeddingTable (note Phase 8)

Le déplacement d'un foyer vers une table (`moveHouseholdToTable`,
Phase 7.5-3d) applique un pattern **check-then-act DANS une transaction** :
la `WeddingTable` correspondante est vérifiée puis `guests.table_number`
est écrit pour tous les membres du foyer, au sein de la même transaction
applicative (aucune fenêtre de course applicative).

Sur PostgreSQL, deux transactions concurrentes qui vérifient/déplacent —
ou suppriment — LA MÊME table peuvent théoriquement s'inter-bloquer
(deadlock) ; Prisma lèverait alors une erreur `P2034` (write conflict /
deadlock detected) à l'appel.

En pratique le risque est négligeable à court terme : un seul mariage actif
par tenant, peu de gestionnaires simultanés sur le même plan de table.
**Aucune mesure n'est requise aujourd'hui** — le point est documenté pour
la Phase 8 si des écritures concurrentes deviennent probables :

- verrouillage déterministe (ex. `SELECT ... FOR UPDATE` sur la
  `WeddingTable` AVANT le `updateMany`) ou retry borné sur `P2034` ;
- surveillance des logs PostgreSQL (`deadlock detected`) et des erreurs
  Prisma `P2034` côté application.

## 8-ter. ⚠️ Migration corrective `wedding_tables` (drift Phase 7 résolu)

Historique : la Phase 7 (commit `6a95d0b`) avait ajouté le modèle
`WeddingTable` à `prisma/schema.prisma` et au miroir SQLite **sans**
migration PostgreSQL committée. Le check CI « Migrate check »
(`prisma migrate diff --from-migrations → --to-schema-datamodel`)
échouait donc avec un drift (table + 2 index + FK manquants). La
migration `20261207223000_add_wedding_tables` comble ce manque : DDL
généré par `prisma migrate diff --from-empty` (naming Prisma exact),
appliqué automatiquement par `docker compose` (service `migrate`).

Deux cas possibles sur un VPS déjà déployé :

- **Cas nominal** — la table n'existe pas encore en base (aucun `db
  push` manuel n'a été exécuté depuis la Phase 7) : rien à faire, le
  service `migrate` crée `wedding_tables` au prochain démarrage.
  Vérification : `docker compose exec db psql -U ae_user ae_weddings -c
  "\\d wedding_tables"`
- **Cas db push manuel** — la table existe déjà (créée hors migrations,
  ex. `prisma db push` exécuté à la main après la Phase 7) :
  `prisma migrate deploy` échouerait (`relation already exists`).
  Marquer la migration comme déjà appliquée SANS l'exécuter, depuis le
  conteneur app :

  ```bash
  docker compose exec app bunx prisma migrate resolve --applied \
    20261207223000_add_wedding_tables
  ```

  Puis vérifier que la structure de la table correspond bien au schéma
  attendu : colonnes `number`, `label`, `capacity`, `sortOrder` (non
  mappé — la colonne garde ce nom camelCase), unicité `(wedding_id,
  number)` — cf. la migration `20261207223000_add_wedding_tables`.

## 8-quater. ⚠️ Note performance — lecture bulk des foyers (Phase 7.5-4a)

`GET /api/weddings/[weddingId]/households` charge TOUS les foyers + leurs
membres + les orphelins en 2 requêtes plates (zéro N+1) et le dashboard
re-fetch la liste complète après chaque mutation (pas d'optimistic). Pour
un mariage de taille usuelle (≤ 300 foyers) c'est une réponse unique et
rapide. **Si un mariage dépasse 300 foyers, envisager une pagination ou un
optimistic update pour le re-fetch** — à évaluer avec des métriques réelles
avant d'ajouter de la complexité (le payload reste borné : foyers × membres
moyens, quelques centaines de Ko au pire).

## 9. Checklist post-déploiement

- [ ] `docker compose ps` : tous les services healthy ; `migrate` Exit 0
- [ ] Données migrées : `docker compose exec db psql -U ae_user ae_weddings -c "SELECT count(*) FROM guests;"`
- [ ] `POST /api/chat` streame en direct (test Studio IA, tokens visibles)
- [ ] Publication d'un mariage → `/m/{slug}` accessible publiquement
- [ ] RSVP invité via lien email (couple slug+token revalidé serveur)
- [ ] Emails réels reçus (bouton « Voir mon invitation » → lien absolu OK)
- [ ] Voie B : `pm2 startup` actif (survit au reboot) + `pm2 monit`
- [ ] Sauvegardes programmées : `pg_dump` + dossier `uploads/`
- [ ] Point §8 traité si le temps réel est requis dès le jour 1
- [ ] Point §8-bis évalué si plusieurs gestionnaires modifient le même plan de table simultanément (note Phase 8)
- [ ] Point §8-ter : migration `20261207223000_add_wedding_tables` appliquée OU marquée `--applied` (cas db push manuel)
