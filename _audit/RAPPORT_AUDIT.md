# RAPPORT D'AUDIT COMPARATIF — AE WEDDINGS

**Date** : 2025 · **Auditeur** : Architecte Logiciel Senior
**Périmètre** : extraction comparative (lecture seule) de 3 dépôts GitHub pour enrichir AE Weddings (Next.js 14/16 + Prisma + PostgreSQL + VPS + Agent IA).
**Règle respectée** : aucune modification de code. Les dépôts ont été clonés en lecture seule dans `_audit/` (clones shallow). Aucun fichier de production touché, aucun commit.

---

## PRÉAMBULE — ACCESSIBILITÉ DES DÉPÔTS

| Dépôt | Statut | Preuve |
|---|---|---|
| `sakeenah-wedding/template` | **AUDITÉ** (v2.2.1, commit `eab94c0`) | Clone OK |
| `savazar01/wedplanai` | **INACCESSIBLE — 404** | `GET /repos/savazar01/wedplanai` = 404 (avec et sans authentification PAT). L'utilisateur `Savazar01` existe mais ses dépôts publics sont : `ai_mypandits`, `puja-planner-pro`, `savazai-presenter`, `savazar-summit`. Le dépôt a été **supprimé, renommé ou passé en privé**. |
| `fredbenenson/git-hitched` | **AUDITÉ** (Rails 8, `db/schema.rb` v2026_03_24) | Clone OK |

**Recherche de substitution pour WedPlanAI** : 4 dépôts homonymes trouvés (`danghoangsqtt-sys/wedplanai` = React/Vite+Supabase, `DevGoyalG/WedPlanAI` = Python, `p1kmr/WedPlanAI` = vide, `datawithshoaib/WedPlanAI` = Python multi-agents) — **aucun ne correspond** au profil décrit (Next.js + Drizzle + dashboard multi-tenant). Un code search GitHub sur `WeddingSwitcher` et `public-rsvp-form` ne retourne aucun dépôt Next.js/Drizzle correspondant.

**Conséquence** : toutes les colonnes "WedPlanAI" du rapport sont marquées **« non vérifiable »**. Pour compléter l'audit : fournir l'URL corrigée, ou rendre le dépôt public, ou vérifier les noms (`wedplanai` vs autre). **Je n'invente rien** : les références `src/db/schema.ts`, `public-rsvp-form.tsx`, `WeddingSwitcher` citées dans la spec n'ont pas pu être vérifiées.

> ⚠️ **Avertissement structurel sur Sakeenah** : le DDL complet est **absent du dépôt**. Seul fichier SQL : `src/server/db/migrations/001-add-unique-wish-constraint.sql`. `CONTRIBUTING.md` référence `src/server/db/schema.sql.example` qui **n'existe pas** (doc déplacée vers le wiki GitHub en v2.2.0, cf. `CHANGELOG.md`). Les tables ci-dessous sont donc **déduites des requêtes SQL du code** (fiable, mais à confirmer sur le wiki).

---

## SECTION 1 — MATRICE DE CORRESPONDANCE

| Domaine | Notre état actuel (Phases 1–6) | Sakeenah | WedPlanAI | Git-Hitched | Verdict |
|---|---|---|---|---|---|
| **Modèle multi-tenant** | Prisma `wedding_id` sur toutes les tables métier + garde applicatif `tenancy.ts` (rôles observer/planner/owner/super_admin) + `PUBLISHED_FILTER` public | Tenant = `invitations.uid` (slug) présent dans `agenda`/`banks`/`wishes` ; isolation 100% applicative, **zéro auth, zéro RLS**, CORS `*` | Non vérifiable | **Zéro multi-tenant** : template mono-mariage à forkere (`config/initializers/wedding.rb` = constante `WEDDING`) | **Notre modèle est supérieur**. Rien à copier. À vérifier : tout nouveau modèle portera `weddingId` (règle Sakeenah `CONTRIBUTING.md:40` « Filter DB queries by wedding UID » est déjà notre règle `tenancy.ts`) |
| **Gestion des invités** | Table `guests` simple : name, email, rsvp_status, table_number (Int), dietary_reqs, guest_token, email_sent_at (`prisma/schema.prisma:187-208`) | **Invités hors base** : nom encodé base64 dans l'URL `?guest=`, persisté en localStorage 30j | Non vérifiable | **Modèle « Household »** (= table `invites`) : foyer → invités (`guests.invite_id`), invité primaire (`is_primary`), foyers liés (`linked_invite_id`), agrégats recalculés | **À ADOPTER (Critique)** : concept Household traduit en Prisma (`households` + `guests.householdId`). Base indispensable pour emails groupés, plan de table par famille, RSVP familial |
| **RSVP** | 1 statut global par invité (`pending/confirmed/declined/maybe`) + dietary, via token slug+token (`/api/m/[slug]/invitation/[token]/rsvp`), rate limit + temps réel | RSVP implicite via `wishes.attendance` (enum ATTENDING/NOT_ATTENDING/MAYBE) + livre d'or | Non vérifiable | **Multi-événement tri-état** : `rsvps(guest_id, event_id) UNIQUE`, `attending Boolean?` (nil/true/false), pré-création `ensure_rsvps_exist`, `responded_at`, invitation par foyer×événement (`event_invites`) | **À ADAPTER (Important)** : garder notre flux token (plus sûr que lookup email git-hitched), ajouter `event_rsvps` si besoin multi-événement ; récupérer le tri-état nil/true/false et `responded_at` |
| **Plan de table** | Absent (un simple `table_number` Int sur Guest) | Absent | Non vérifiable | **Algorithme complet** : `seating_tables` (formes, top/bottom seats, bouts), `seat_assignments` (UNIQUE rsvp, UNIQUE table+position, `locked`), `Seating::AutoAssigner` worst-fit grouping + `Mover` (swap/table/unseated) + undo snapshot | **À ADOPTER (Critique)** : schéma + algorithme traduits en TS/Prisma (pseudo-code en Section 3). UI drag&drop à refaire avec `@dnd-kit` (déjà dans nos deps) |
| **Emails** | `resend` ^6.41.0 installé ; Phase 6 prévoit `sendInvitationEmails` (1 template invitation, token URL) | **Absente** (aucun email dans le dépôt) | Non vérifiable | **10 types** via `rsvp_mailer` + `hotel_booking_mailer` : invitation, confirmation auto (1re réponse), update_notification, reminder non-répondants, admin_notification, children_preferences (+notif), hotel ×3. Liens tokenisés signés (30j/60j), email test | **À ADOPTER (Important)** : la suite de déclencheurs git-hitched comme roadmap produit (Section 3.4) ; notre Resend remplace ActionMailer ; garder nos tokens DB (pas de MessageVerifier Ruby) |
| **Déploiement VPS** | Rien de livré encore (Étape 5 Phase 6 planifiée : Dockerfile/PM2 + Nginx) | `docker-compose.yaml` **dev-only** (bind mount, `bun run dev`, creds plaintext, healthcheck DB seulement) + Dockerfile `oven/bun:1` ; prod visée = Cloudflare Workers (`wrangler.jsonc.example`) | Non vérifiable | Dockerfile **production** multi-stage (ruby-slim, jemalloc, puma) + `render.yaml` (PaaS Render, `preDeployCommand: db:migrate`) — **pas de docker-compose** | **À ADAPTER** : structure de services Sakeenah (app+db+healthcheck) mais en mode **production** ; inspiration Dockerfile prod git-hitched (multi-stage, env prod explicite) ; compose à écrire pour Next standalone + Nginx + Certbot (Section 5) |
| *Sécurité accès public* | `PUBLISHED_FILTER` + vérification jointe slug+token + 404 générique + rate limit | `DELETE /api/:uid/wishes/:id` public non authentifié ; CORS `*` | Non vérifiable | Gate par code partagé + HTTP Basic admin | **Notre approche est déjà plus sûre** — ne rien prendre |
| *UX invitation publique* | Site `/m/[slug]` : hero, programme, galerie, maps, WhatsApp (statique) | Gate d'ouverture + audio au geste utilisateur + countdown + Maps iframe + cadeaux IBAN copiables + scrollspy bottom bar + motion presets reduced-motion + confetti/marquee | Non vérifiable | Screenshots seulement (`docs/screenshots/`, 26 captures) | **À ADAPTER (Important)** : gate + countdown + audio + Maps = les 4 apports concrets Sakeenah (Section 4) |
| *Liens invités personnalisés* | `guest_token` UUID en base, vérifié avec le slug (inviolable) | `?guest=base64(nom)` non enregistré, falsifiable, bug encodage non-ASCII (`generate-links.js` vs `src/lib/base64.js:48-69`) | Non vérifiable | Lien re-entrée RSVP signé (`MessageVerifier`, 30j) + page enfants (60j) | **Ne pas copier Sakeenah** (pattern falsifiable). Garder nos tokens DB. Idée à garder : **nettoyage d'URL après ouverture** (privacy, `invitation-context.jsx:92-126`) |
| *Programme du jour* | `program` (time HH:mm, title, description, sortOrder) | `agenda` (title, date, start_time, end_time, location, address, order_index) | Non vérifiable | `events` (multi-événements avec attire, maps, images) | Sakeenah ≈ notre programme avec end_time/lieu en plus → enrichissement léger optionnel. `events` git-hitched = condition du RSVP multi-événement |
| *Admin & imports/exports* | CRUD guests + emailSentAt ; pas d'import/export fichier | Absent | Non vérifiable | Import via **URL Google Sheets → CSV** (`admin/imports_controller.rb`), exports Excel `caxlsx` (1 feuille/événement + résumés), édition RSVP en ligne, linking foyers avec autocomplétion, opt-out reminder | **À ADAPTER (Important)** : import CSV (parser côté API Next) + export XLSX ; édition RSVP admin inline |

---

## SECTION 2 — SCHÉMAS DE BASE DE DONNÉES À INTÉGRER

### 2.1 Tables manquantes dans notre schéma Prisma

| Table proposée | Source | Priorité | Rôle |
|---|---|---|---|
| `households` | git-hitched `invites` (`db/schema.rb:88-100`) | **Critique** | Foyer : unité d'invitation, d'envoi email et de regroupement plan de table |
| `seating_tables` | git-hitched `db/schema.rb:126-142` | **Critique** | Tables physiques du plan de salle (formes, capacités par côté) |
| `seat_assignments` | git-hitched `db/schema.rb:113-124` | **Critique** | Place par invité avec verrouillage et unicité |
| `events` | git-hitched `db/schema.rb:27-45` | Important | Cérémonie civile, religieuse, dîner… : condition du RSVP multi-événement |
| `event_rsvps` | git-hitched `rsvps` (`db/schema.rb:102-111`) | Important | Réponse par personne × événement, tri-état |
| `event_invites` | git-hitched `db/schema.rb:17-25` | Important | « Ce foyer est invité à cet événement » (sélection des destinataires) |
| `guest_wishes` (livre d'or) | Sakeenah `wishes` (`src/server/features/wishes/routes.js:34-42`) | Nice-to-have | Messages des invités + attendance |
| `gift_accounts` | Sakeenah `banks` (`src/server/features/invitation/routes.js:45-48`) | Nice-to-have | IBAN/mobile money copiables (section cadeaux) |
| ~~`childcare_requests`~~ | — | — | **Ne pas créer de table** : git-hitched gère childcare par booléens sur Guest (`needs_childcare`, `needs_highchair`) + âge dérivé. Idem `meal_choices` : enum sur Guest. |

### 2.2 Proposition d'ajouts au `schema.prisma` (additifs uniquement, rien d'existant modifié)

> Convention respectée : snake_case `@@map`, `weddingId` sur TOUT nouveau modèle (règle multi-tenant), enums en `String` + validation Zod (SQLite n'a pas d'enums — même pattern que nos `rsvpStatus`/`status`).

```prisma
// ─── FOYER (adapté de git-hitched "invites" / ex-"households") ───────────────
model Household {
  id             String    @id @default(cuid())
  weddingId      String    @map("wedding_id")
  wedding        Wedding   @relation(fields: [weddingId], references: [id], onDelete: Cascade)
  name           String    // "Famille Kabongo", "M. & Mme Ilunga"
  email          String?   // clé d'envoi groupé
  // Agrégats recalculés à l'écriture (jamais source de vérité — cf. §3.1)
  rsvpStatus     String    @default("pending") @map("rsvp_status") // pending|confirmed|declined|maybe
  childrenAttending Boolean @default(false) @map("children_attending") // dérivé : ∃ guest.isChild confirmé
  notes          String?   // message des invités aux mariés
  respondedAt    DateTime? @map("responded_at") // null = n'a jamais répondu
  sendReminder   Boolean   @default(true) @map("send_reminder") // opt-out reminder
  // Foyers inséparables (grands-parents + enfants mariés...) : réponse et
  // plan de table traités comme un seul groupe. Valider : pas d'auto-lien,
  // pas de chaîne (linkedHouseholdId ≠ id, cible non déjà liée).
  linkedHouseholdId String? @map("linked_household_id")

  members Guest[]
  @@index([weddingId])
  @@map("households")
}

// ─── MODIFICATIONS ADDITIVES SUR Guest (colonnes existantes conservées) ──────
// À ajouter au modèle Guest existant :
//   householdId    String?  @map("household_id")   // nullable → migration douce
//   household      Household? @relation(fields: [householdId], references: [id], onDelete: SetNull)
//   firstName      String?  @map("first_name")     // transition : `name` reste la source
//   lastName       String?  @map("last_name")
//   isPrimary      Boolean  @default(false) @map("is_primary")   // chef de famille
//   isChild        Boolean  @default(false) @map("is_child")     // email forcé à null si enfant
//   age            Int?
//   mealChoice     String   @default("tbd") @map("meal_choice")  // tbd|chicken|fish|vegetarian|vegan
//   needsChildcare Boolean  @default(false) @map("needs_childcare")
//   needsHighchair Boolean  @default(false) @map("needs_highchair")
//   receptionSeating String @default("with_parents") @map("reception_seating") // with_parents|kids_area

// ─── MULTI-ÉVÉNEMENTS (adapté de git-hitched events/event_invites/rsvps) ─────
model WeddingEvent {
  id             String  @id @default(cuid())
  weddingId      String  @map("wedding_id")
  wedding        Wedding @relation(fields: [weddingId], references: [id], onDelete: Cascade)
  name           String    // "Cérémonie religieuse"
  subtitle       String?
  date           DateTime?
  startTime      String?   @map("start_time") // HH:mm — même convention que `program`
  timeDescription String?  @map("time_description")
  location       String?
  address        String?
  mapUrl         String?   @map("map_url")
  attire         String?   // dress code
  attireDescription String? @map("attire_description")
  description    String?
  sortOrder      Int       @default(0) @map("sort_order")
  // ⚠️ git-hitched a une colonne morte `events.meal_type` (jamais lue) — ne pas reproduire
  @@index([weddingId])
  @@map("events")
}

model EventInvite {
  id          String    @id @default(cuid())
  weddingId   String    @map("wedding_id")
  eventId     String    @map("event_id")
  householdId String    @map("household_id")
  @@unique([eventId, householdId]) // un foyer invité à un événement au plus une fois
  @@index([weddingId])
  @@map("event_invites")
}

model EventRsvp {
  id        String   @id @default(cuid())
  weddingId String   @map("wedding_id")
  eventId   String   @map("event_id")
  guestId   String   @map("guest_id")
  // Tri-état git-hitched : Boolean? — null=attente, true=présent, false=décliné.
  // SQLite/Prisma : `Boolean?` est supporté.
  attending Boolean?
  @@unique([eventId, guestId]) // 1 réponse par personne et par événement
  @@index([weddingId])
  @@map("event_rsvps")
}

// ─── PLAN DE TABLE (adapté de git-hitched seating_tables/seat_assignments) ───
model SeatingTable {
  id          String  @id @default(cuid())
  weddingId   String  @map("wedding_id")
  name        String  // "Table 1", "Table famille A"
  shape       String  @default("rect")  // rect | curve
  seatCount   Int     @map("seat_count")
  topSeats    Int     @default(0) @map("top_seats")    // grand côté 1
  bottomSeats Int     @default(0) @map("bottom_seats") // grand côté 2
  hasLeftEnd  Boolean @default(false) @map("has_left_end")  // bout gauche
  hasRightEnd Boolean @default(false) @map("has_right_end") // bout droit
  posX        Int     @default(0) @map("pos_x") // canvas du planner
  posY        Int     @default(0) @map("pos_y")
  sortOrder   Int     @default(0) @map("sort_order")
  // Invariant à valider côté app : seatCount = topSeats + bottomSeats + bouts
  @@unique([weddingId, name])
  @@index([weddingId])
  @@map("seating_tables")
}

model SeatAssignment {
  id             String       @id @default(cuid())
  weddingId      String       @map("wedding_id")
  // Référence l'invité (mode simple) — si multi-événement actif, référencer
  // EventRsvp à la place et vérifier même événement que la table (invariant git-hitched).
  guestId        String       @unique @map("guest_id") // 1 siège max par invité
  seatingTableId String       @map("seating_table_id")
  seatPosition   Int          @map("seat_position")
  locked         Boolean      @default(false) // immunisé au re-randomize
  @@unique([seatingTableId, seatPosition]) // 1 occupant max par place
  @@index([weddingId])
  @@map("seat_assignments")
}

// ─── NICE-TO-HAVE (adaptés de Sakeenah, multi-tenantisés) ────────────────────
model GuestWish {
  id        String   @id @default(cuid())
  weddingId String   @map("wedding_id")
  wedding   Wedding  @relation(fields: [weddingId], references: [id], onDelete: Cascade)
  name      String
  message   String
  attendance String  @default("ATTENDING") // ATTENDING|NOT_ATTENDING|MAYBE (enum Sakeenah)
  createdAt DateTime @default(now()) @map("created_at")
  @@unique([weddingId, name]) // contrainte anti-doublon Sakeenah (001-add-unique-wish-constraint.sql)
  @@index([weddingId])
  @@map("guest_wishes")
}

model GiftAccount {
  id            String  @id @default(cuid())
  weddingId     String  @map("wedding_id")
  wedding       Wedding @relation(fields: [weddingId], references: [id], onDelete: Cascade)
  bank          String  // "Rawbank", "M-Pesa"
  accountNumber String  @map("account_number")
  accountName   String  @map("account_name")
  sortOrder     Int     @default(0) @map("sort_order")
  @@index([weddingId])
  @@map("gift_accounts")
}
// Wedding : ajouter `households Household[]`, `events WeddingEvent[]`, `wishes GuestWish[]`, `giftAccounts GiftAccount[]`
```

**Notes de traduction Prisma vs Rails** :
- `attending Boolean?` sur `EventRsvp` reproduit le tri-état Rails (nil/true/false) — c'est un choix délibéré, pas un `String`.
- git-hitched ne stocke **jamais** le nombre d'enfants : il est **dérivé** par comptage (`Guest.children`, `where(needsChildcare)`, tranches d'âge à la volée). Idem `childrenAttending` recalculé à chaque sauvegarde (`app/controllers/rsvps_controller.rb:118,148`).
- `invites.attending` (agrégat foyer) devient `households.rsvpStatus` pour rester cohérent avec notre vocabulaire à 4 états.
- SQLite n'a pas d'enum : valider en Zod (`src/lib/validators.ts`), comme déjà fait pour `rsvpStatus`.
- Migration PostgreSQL VPS : tous ces ajouts portent déjà le nommage snake_case choisi pour ça (`prisma/schema.prisma:38-40`) — basculer `datasource` sur `postgresql` + `prisma migrate` suffira.

---

## SECTION 3 — LOGIQUE MÉTIER À EXTRAIRE (SANS CODE)

### 3.1 Household / Foyer *(source : git-hitched `app/models/invite.rb`, `guest.rb`)*

- **Unité d'invitation** : le foyer porte le `name` (ex. "Famille Kabongo") et l'email d'envoi ; les invités individuels lui sont rattachés (`guests.householdId`). Un invité `isPrimary` désigne le "chef de famille" (destinataire principal, affichage "vous et votre famille").
- **Agrégats dérivés, jamais source de vérité** : le RSVP est strictement **par personne** ; le foyer ne porte que des agrégats recalculés à l'écriture (`attending`, `children_attending`, `responded_at`). Ne jamais faire confiance à un agrégat stocké sans le recalculer.
- **Foyers liés (`linkedHouseholdId`)** : deux foyers partageant une réponse (grands-parents + famille d'en face) sont traités comme un seul groupe partout — filtres admin, emails (le lié est ignoré des reminders), plan de table (inséparables). Valider : pas d'auto-lien, pas de chaîne (`app/models/invite.rb:41-50`).
- **Enfants** : `isChild` + `age` ; l'email de l'enfant est forcé à null ; `reception_seating` (avec les parents / espace enfants) et `needs_highchair` sont des préférences par enfant.
- **Adaptation à prévoir** : git-hitched est mono-tenant — notre `Household` porte `weddingId` et nos emails doivent encoder le couple `slug + guest_token` (pas seulement l'ID du foyer).

### 3.2 RSVP multi-événement *(source : `app/controllers/rsvps_controller.rb`, `app/models/rsvp.rb`)*

- **Deux granularités** : `event_invites` (foyer × événement = qui est invité à quoi) vs `event_rsvps` (personne × événement = qui vient à quoi). Le RSVP n'existe que pour les événements auxquels le foyer est invité.
- **Tri-état** : `attending Boolean?` — nil = en attente, true = présent, false = décliné. Plus expressif que notre `String` à 4 valeurs, et directement comptable.
- **Pré-création** (`ensure_rsvps_exist`, lignes 169-175) : dès qu'un foyer est ouvert dans le wizard, créer les lignes RSVP `nil` pour chaque (invité × événement invité). L'UI devient une simple grille de toggles.
- **Flux wizard 3 étapes** : ① gestion des convives (ajouter/supprimer membres, enfants, childcare) → ② grille invité × événement → ③ notes libres → `responded_at` posé à la fin. Ré-entrable indéfiniment.
- **Horodatage** : `responded_at` au niveau foyer, posé à la 1re réponse (déclenche l'email de confirmation), les modifications suivantes déclenchent une notification de mise à jour.
- **Agrégat enfants** : `children_attending` recalculé à chaque sauvegarde du foyer.

### 3.3 Plan de table — algorithme worst-fit grouping *(source : `app/services/seating/auto_assigner.rb`, `mover.rb`, `app/models/seating_table.rb`)*

```
AUTO-ASSIGNATION (par événement, dans une transaction) :
1. figer les sièges locked=true (intouchables)
2. supprimer toutes les assignations non verrouillées
3. calculer les positions libres de chaque table :
   1..seat_count moins les positions prises par les verrouillés
4. candidats = RSVP "présent" non verrouillés
5. regrouper par foyer : clé = linkedHouseholdId ?? householdId
   (les foyers liés voyagent ensemble) — trier par taille DÉCROISSANTE
6. pour chaque groupe (du plus grand au plus petit) :
     tant que le groupe n'est pas placé :
       choisir la table au MAXIMUM de places libres  ← WORST-FIT
       si aucune : ajouter le reste à la liste "non-placés" et sortir
       assigner min(taille_restante, places_libres) aux premières positions libres
       décompter les places
7. retourner (nombre assignés, liste des non-placés)
```

**Pourquoi worst-fit** : sacrifier systématiquement la table la plus vide aux gros groupes préserve de petites tables pour les petits groupes — meilleure répartition avec un algorithme O(n×t) trivial.
**Invariants de données** : 1 siège max par RSVP (`@unique`), 1 occupant max par (table, position), RSVP et table du **même événement**, siège `locked` immunisé, `seat_count = top + bottom + bouts` (numérotation horaire : haut → bout droit → bas → bout gauche).
**Mouvements manuels** (`Mover`) : `seat` (avec **swap automatique** si occupé), `table` (remplit les prochaines places libres), `unseated` ; erreurs typées (`dest_locked`, `not_enough_room`…) ; **undo à 1 niveau** via snapshot de l'état avant modification (en session — chez nous : en mémoire serveur ou Zustand côté client).
**⚠️ Quirk à ne PAS reproduire** : chez git-hitched, visiter la page du planner **efface les assignations non verrouillées** (`seating_controller.rb:22-25`) — comportement destructif accidentel.
**Non géré par l'algorithme** (donc libre à nous) : préférences enfants, régimes, relations entre foyers différents.

### 3.4 Emails automatisés *(source : `app/mailers/rsvp_mailer.rb`, `app/views/rsvp_mailer/*`, `admin/emails_controller.rb`)*

Déclencheurs à reproduire (notre Resend remplace ActionMailer) :

| Email | Déclencheur | Variables clés |
|---|---|---|
| **Invitation** | Envoi bulk admin | `manage_url` = lien tokenisé du foyer |
| **Confirmation** | Auto à la **1re** réponse (`responded_at` null→date) | récap invités + événements + `manage_url` |
| **Update notification** | Auto aux modifications suivantes | idem confirmation |
| **Reminder** | Bulk admin aux non-répondants (scope `responded_at IS NULL AND send_reminder AND NOT linked`) | `manage_url` |
| **Admin notification** | Auto à **chaque** RSVP | statut dans le sujet (Présent/Décliné), notifie `ADMIN_NOTIFICATION_EMAIL` |
| **Preferences enfants** | Bulk admin aux foyers avec enfants confirmés | `preferences_url` (token 60j) |

- **Liens tokenisés** : git-hitched utilise des tokens **cryptographiques** (MessageVerifier signé, expiration 30j/60j) plutôt qu'un stockage DB. Chez nous, garder nos `guestToken` UUID en base (révocables côté serveur, vérifiés avec le slug — plus fort), mais retenir la **durée** d'expiration et le fait que tout lien email contient : id du foyer/invité + signature/val.
- **Email test** : bouton « Send Test Email » pour les 5 types principaux vers `TEST_EMAIL_ADDRESS` (`emails_controller.rb:52-79`).
- **Calcul des destinataires avec "skips"** : la page d'envoi bulk affiche cibles + exclusions calculées à la volée (déjà répondu, opt-out, foyer lié ignoré, email null).
- **Pas de table d'historique d'emails** chez git-hitched — chez nous, `guests.emailSentAt` existe déjà ; recommandation : élargir à une petite table `email_logs` (weddingId, guestId, type, sentAt) pour l'historique et le retry.
- **À ne pas reproduire** : l'« Export Google Sheets » est un stub (redirection avec notice, `emails_controller.rb:30-32`).

---

## SECTION 4 — COMPOSANTS UI & UX À RÉUTILISER

### Depuis Sakeenah (React, directement adaptable)

| Composant | Fichier source | Adaptation « Or & Noir » |
|---|---|---|
| **Gate d'ouverture d'invitation** (landing → site) | `src/app.jsx` (state `isInvitationOpen`) + `src/features/invitation/components/landing-page.jsx` + transitions `AnimatePresence mode="wait"` presets `pageEnter/pageExit` de `src/lib/motion.js:92-109` | Porte noire ornée de monogramme doré, bouton « Ouvrir l'invitation » en or massif, transition fade+y 0.8s — l'audio démarre **au clic** (conformité autoplay) |
| **Countdown** | `src/features/invitation/components/hero.jsx:34-81` (`CountdownTimer`, `setInterval` 1s, cartes {days,hours,minutes,seconds}) | Cartes chiffres en or sur fond noir, libellés FR (`hero.days`…), brancher sur `weddings.date` |
| **Google Maps iframe + bouton itinéraire** | `src/features/location/components/location.jsx:72-81` (iframe `maps_embed`, `loading="lazy"`) + bouton `maps_url` (l.123-136) | Carte détourée cadre doré ; notre `weddings.mapUrl` existe déjà — ajouter le champ `maps_embed` (URL embed) et le bouton « Itinéraire » |
| **Audio ambiant** | `src/hooks/use-audio.js` : `new Audio()`, loop, play **uniquement sur geste utilisateur**, pause auto sur `visibilitychange`/`blur`, reprise au focus ; bouton flottant dans `src/components/layout/layout.jsx:57-82` | Contrôles Or & Noir, titre de la musique en toast ; gérer la pause hors onglet (déjà implémenté là-bas) |
| **Section cadeaux / IBAN copiable** (« enveloppe numérique ») | `src/features/gifts/components/gifts.jsx` : `navigator.clipboard.writeText` + état `copiedAccount` 2s, section masquée si vide | Cartes banque en noir/or, check doré après copie + toast sonner ; alimenté par `gift_accounts` (§2) |
| **Bottom bar scrollspy mobile** | `src/components/layout/bottom-bar.jsx` : `IntersectionObserver` avec `rootMargin: "-20% 0px -80%"`, items dynamiques (section Gifts masquée sans banks) | Barre noire translucide (glassmorphism) icônes dorées |
| **Système de motion presets + reduced-motion** | `src/lib/motion.js` (169 lignes) : tokens DURATION/EASE/LIFT, presets `fade/fadeUp/scaleIn`, `staggerContainer`, bascule automatique en variantes opacity-only si `useReducedMotion()` | Porté tel quel dans nos presets framer-motion (déjà en deps ^12) — bonne pratique a11y |
| **Nettoyage d'URL après ouverture** (privacy) | `src/features/invitation/invitation-context.jsx:92-126` : après lecture du `?guest=`, `window.history.replaceState({}, "", "/")` | À retenir : chez nous le token reste nécessaire pour le RSVP → **ne pas** nettoyer l'URL de l'invitation tokenisée ; à faire uniquement si on adopte des liens `?guest=nom` cosmétiques |
| *Bonus décoratifs* | `confetti.jsx`, `marquee.jsx`, `FloatingHearts` (`hero.jsx:83-139`) | Nice-to-have ; confettis dorés |

### Depuis git-hitched (Rails — logique à re-traduire en React)

| Composant | Fichier source | Adaptation |
|---|---|---|
| **Planner de table drag & drop** | Modèle : `app/models/seating_table.rb` (numérotation horaire, validation layout) ; DnD : `app/javascript/controllers/seating_controller.js` + Turbo Streams ; actions : `admin/seating_controller.rb` (randomize/move/undo/lock_all/clear/shuffle/toggle_lock) | Refaire avec **`@dnd-kit`** (déjà dans nos deps) : canvas avec tables rect/curve positionnées (`posX/posY`), sièges numerotés, drag invité→siège avec swap, lock par siège, undo 1 niveau ; thème noir/or |
| **Wizard RSVP 3 étapes** | Flux `rsvps_controller.rb` (guests → events → notes) + pré-création RSVP (`ensure_rsvps_exist:169-175`) | Stepper Or & Noir : ① convives ② grille événements ③ message ; ré-entrable via notre token |
| **Édition RSVP admin inline** | `app/controllers/admin/rsvps_controller.rb:43-72` (nested guests + rsvps + option envoi confirmation) | Ajouter à notre dashboard Gestionnaire : éditer les réponses au nom d'un invité |
| **Dashboard admin agrégé** | `admin/dashboard_controller.rb` (totaux, répartition repas, enfants/childcare, 10 dernières notes) | Enrichir notre dashboard : compteurs + répartition mealChoice en cards dorées |
| **Undo snapshot** (1 niveau) | `admin/seating_controller.rb:79-129` | Pattern génial de simplicité : snapshot de l'état avant action, bouton "Annuler" |
| **Linking de foyers avec autocomplétion** | `admin/invites_controller.rb:60-87` (recherche JSON + validation anti-chaîne) | UI de liaison dans notre gestion des invités |

### WedPlanAI
Non vérifiable (404). Les composants cités dans la spec (`WeddingSwitcher`, `public-rsvp-form.tsx`, kanban vendors, calendrier) **n'ont pas pu être audités**. À noter pour un audit complémentaire : notre équivalent du switcher existe déjà via `/dashboard` → liste des mariages accessibles.

---

## SECTION 5 — CONFIGURATION VPS & DÉPLOIEMENT

### 5.1 Comparaison des configurations

| Aspect | Sakeenah `docker-compose.yaml` + `Dockerfile` | Git-Hitched `Dockerfile` + `render.yaml` | Recommandation AE Weddings |
|---|---|---|---|
| Objectif | **Dev uniquement** : bind mount `.:/app`, `CMD ["bun","run","dev"]`, creds Postgres plaintext (`sakeenah:sakeenah`) | **Production** : multi-stage ruby-slim, `RAILS_ENV=production`, jemalloc, healthcheck, puma via thrust | Multi-stage **production** Node |
| Services | `app` + `db` (postgres:16-alpine, healthcheck `pg_isready` 5s/5retries, volume `pgdata`) ; **pas de reverse proxy ni TLS** | App + DB managée Render (`basic-256mb`), `preDeployCommand: db:migrate` | `app` + `db` + `nginx` + `certbot` (+ `minio` optionnel) |
| Migrations | Montage `./src/server/db/migrations:/docker-entrypoint-initdb.d` **piégé** : le DDL de base est absent du repo → DB vierge jamais initialisée | `db:migrate` avant déploiement (bonne pratique) | `prisma migrate deploy` à l'entrypoint avant démarrage |
| Portabilité | Cible réelle = Cloudflare Workers (`wrangler.jsonc.example`, assets binding SPA) — Docker ne sert qu'au dev | Render PaaS ; Docker pour "build'n'run by hand" (Kamal) | 100% VPS auto-hébergé, zéro dépendance PaaS/Edge |
| Leçon clé | Le healthcheck **DB seul** ne protège pas l'app ; aucun healthcheck app | Le `preDeployCommand` migrations = ordre de démarrage propre | Healthcheck sur **app ET db** |

### 5.2 Recommandation pour notre VPS (à mettre en œuvre en Phase 6 Étape 5)

**Services `docker-compose.prod.yml`** :

```yaml
# app      : build multi-stage Node (FROM node:22-alpine AS deps → builder → runner),
#            Next.js output:standalone → CMD ["node","server.js"], port 3000 en interne,
#            volume uploads partagé (/app/uploads ↔ /data/uploads), healthcheck curl /api/health,
#            depends_on: db: condition: service_healthy
# db       : postgres:16-alpine (basculer notre datasource Prisma SQLite→PostgreSQL au passage,
#            notre nommage snake_case a été conçu pour ça — cf. prisma/schema.prisma:38-40),
#            volume pgdata, healthcheck pg_isready, PAS de port exposé publiquement
# nginx    : reverse proxy 80/443 → app:3000, TLS via certbot, gzip, HTTP/2
# certbot  : renouvellement Let's Encrypt (cron webroot)
# minio    : OPTIONNEL si on veut externaliser /uploads (S3-compatible) — sinon volume Docker suffit
```

**Nginx — 3 points critiques pour nos fonctionnalités existantes** :
1. **SSE / streaming IA** : notre `/api/chat` streame en SSE → `proxy_buffering off;` (ou `X-Accel-Buffering no`) + `proxy_read_timeout 300s` sur cette location, sinon le flux de l'agent est bufferisé et « bloque » côté client.
2. **Uploads média** : `client_max_body_size 25m;` (nos uploads disque local `/uploads/{weddingId}/`).
3. **Headers de sécurité** + `proxy_set_header Host/X-Forwarded-*` (Next `assetPrefix` et cookies behind proxy).

**Variables d'environnement critiques** (jamais en clair dans le repo, via `.env` chmod 600 ou secrets Docker) :
- `DATABASE_URL` (PostgreSQL : `postgresql://user:pass@db:5432/aeweddings`)
- `RESEND_API_KEY` (installé, ^6.41.0) + `EMAIL_FROM` (domaine vérifié Resend)
- Clé API du provider IA (Phase 6 : `OPENAI_API_KEY` ou équivalent du gateway)
- `APP_URL` / `NEXTAUTH_URL` (URL publique absolue — indispensable pour les liens tokenisés dans les emails `/m/{slug}/invitation/{token}`)
- `NODE_ENV=production`, secret session, seeds admin via migration/entrypoint (pas de seed auto)

**Opérations** : `prisma migrate deploy` à l'entrypoint (leçon git-hitched `preDeployCommand`) ; backups `pg_dump` cron + dump des uploads ; healthchecks sur les 2 services ; logs vers stdout collectés (Docker logging driver) ; **jamais** de bind-mount code en prod (leçon Sakeenah) et jamais de creds plaintext dans le compose.

---

## SECTION 6 — CE QU'IL NE FAUT SURTOUT PAS COPIER

| Élément | Dépôt | Pourquoi |
|---|---|---|
| **Runtime Bun** (`Dockerfile oven/bun:1`, `bun.lockb`) | Sakeenah | Notre stack = Node.js sur VPS ; incompatible avec notre toolchain bun-local + build Next standalone |
| **Hono + @hono/node-server** | Sakeenah | Double couche serveur inutile : Next.js Route Handlers font déjà le travail ; 2 runtimes à maintenir |
| **Cloudflare Workers / wrangler.jsonc / Hyperdrive** | Sakeenah | Edge incompatible avec notre exigence « zéro Vercel, auto-hébergé » ; la config prod Sakeenah n'existe que pour CF |
| **CORS `origin: ["*"]` + DELETE public non authentifié** (`wishes/routes.js:120`) | Sakeenah | Faille directe ; nos gardes `tenancy.ts` doivent entourer TOUT endpoint (la règle d'or du projet) |
| **Liens invités = base64(nom) dans l'URL + localStorage 30j comme identité** | Sakeenah | Falsifiable (n'importe quel nom accepté), sans révocation possible, bug encodage non-ASCII entre `generate-links.js` et `src/lib/base64.js:48-69` ; nos tokens UUID vérifiés avec le slug sont strictement supérieurs |
| **Compte des wishes par `UNIQUE(name)`** | Sakeenah | Contournable ; chez nous l'identité existe déjà (`guestId`) |
| **Compte sur le mount `docker-entrypoint-initdb.d` de Sakeenah** | Sakeenah | Le schema.sql de base est absent du repo → DB vierge jamais initialisée ; piège documenté |
| **Toute implémentation Rails/Hotwire/Turbo Streams** | Git-Hitched | Stack Ruby — ne retenir QUE le schéma conceptuel et les flux (le Drag&Drop Turbo Stream devient `@dnd-kit`, les mailers deviennent Resend, le gate devient notre middleware) |
| **`Rails MessageVerifier` comme mécanisme de token invité** | Git-Hitched | Signé sans stockage = non révocable au vol ; garder nos tokens DB révocables (suspension instantanée via `suspendedAt`) ; retenir juste la durée d'expiration |
| **Auth admin par HTTP Basic** (`admin/base_controller.rb`) | Git-Hitched | Nettement inférieur à nos sessions httpOnly + RBAC à 4 niveaux |
| **Modèle mono-tenant** (`config/initializers/wedding.rb`, gate global) | Git-Hitched | Template à forkere par mariage — notre produit est multi-tenant : TOUT modèle emprunté doit porter `weddingId`, et le lookup email (`find_by_email`) doit être scopé au mariage + préférence pour nos tokens |
| **`hotel_bookings` + Stripe** (`db/schema.rb:65-86`, `stripe_webhooks_controller.rb`) | Git-Hitched | Hors périmètre produit (pas demandé) — ignorer en bloc |
| **Colonne morte / stub documenté ≠ implémenté** | Git-Hitched | `events.meal_type` jamais lue ; format d'import CSV du README (l.234-244) ≠ code réel ; « Export Google Sheets » = placeholder — auditer ce qu'on emprunte, pas ce qui est documenté |
| **Drizzle** (si WedPlanAI l'utilise) | WedPlanAI | On garde Prisma — traduire le schéma conceptuel seulement |
| **Patterns dev en prod** (bind mounts, creds plaintext, CMD dev, pas de .dockerignore) | Sakeenah | À réécrire intégralement (Section 5.2) |

---

## PRIORISATION FINALE

| # | Recommandation | Priorité | Effort estimé | Source |
|---|---|---|---|---|
| 1 | Modèle **Household** (foyers + invité primaire + foyers liés + agrégats dérivés) | **Critique** | M | `git-hitched` : `db/schema.rb:88-100`, `app/models/invite.rb` |
| 2 | **Plan de table** : `seating_tables` + `seat_assignments` + AutoAssigner worst-fit + Mover (swap/lock/undo) | **Critique** | L | `git-hitched` : `app/services/seating/*`, `db/schema.rb:113-142` |
| 3 | **Stack VPS prod** : Dockerfile multi-stage Node standalone + compose app/db/nginx/certbot + config Nginx SSE/uploads | **Critique** | M | Synthèse §5 (leçons des 2 dépôts) |
| 4 | **Suite emails** : confirmation auto, reminder non-répondants, admin notification, email test, calcul skips | Important | M | `git-hitched` : `app/mailers/rsvp_mailer.rb` |
| 5 | **RSVP multi-événement** (`events`, `event_invites`, `event_rsvps` tri-état + wizard 3 étapes) | Important | L | `git-hitched` : `rsvps_controller.rb`, `db/schema.rb:17-45,102-111` |
| 6 | **mealChoice (enum) + isPrimary/isChild/age + childcare** sur Guest | Important | S | `git-hitched` : `db/schema.rb:47-63`, `app/models/guest.rb` |
| 7 | **UX invitation** : gate + countdown + Maps embed + audio au geste + scrollspy + presets reduced-motion | Important | M | `sakeenah` : fichiers cités en Section 4 |
| 8 | Import CSV (upload fichier ou URL Google Sheets→CSV) + export XLSX | Important | M | `git-hitched` : `admin/imports_controller.rb`, `app/services/exports/*` |
| 9 | `respondedAt` sur Household + opt-out reminder | Important | S | `git-hitched` : `db/schema.rb:88-100` |
| 10 | Livre d'or (`guest_wishes`) + cadeaux IBAN copiables (`gift_accounts`) | Nice-to-have | S | `sakeenah` : `wishes/routes.js`, `gifts.jsx` |
| 11 | Dashboard enfants par tranches d'âge + page préférences enfants tokenisée | Nice-to-have | S/M | `git-hitched` : `admin/children_controller.rb`, `children_preferences_controller.rb` |
| 12 | Planner canvas positions `posX/posY` + shuffle par table | Nice-to-have | M | `git-hitched` : `db/schema.rb:126-142` |

**Synthèse en une phrase** : git-hitched apporte le **cœur métier** à traduire en Prisma (foyers, RSVP tri-état multi-événement, plan de table worst-fit, suite d'emails) ; Sakeenah apporte la **couche émotionnelle du site invité** (gate, countdown, audio, maps, cadeaux) et des **leçons de sécurité négatives** (à ne pas copier) ; notre socle multi-tenant + tokens + tenancy.ts reste le fondement sur lequel tout cela se greffe — et WedPlanAI attend une URL valide pour être auditable.

*Fin du rapport. Aucune implémentation réalisée, conformément à la consigne.*
