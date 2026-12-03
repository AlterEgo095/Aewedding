/**
 * AE WEDDINGS — Migration de DONNÉES SQLite → PostgreSQL (Phase 6.5, Étape 1)
 * ============================================================================
 *
 * Rôle : transférer les données existantes du fichier SQLite de développement
 * (db/custom.db) vers la base PostgreSQL de production, en préservant les IDs
 * (cuid/uuid) afin que les liens tokenisés (`/m/{slug}/invitation/{token}`),
 * les URLs médias (`/api/media/{mediaId}`) et les slugs publics restent valides.
 *
 * DEUX CLIENTS PRISMA COHABITENT :
 *   · LECTURE  : client SQLite généré EN ISOLEMENT dans
 *                prisma/generated-sqlite (depuis prisma/schema.sqlite.prisma).
 *                Généré automatiquement par ce script s'il est absent
 *                (`bun run db:generate:sqlite-client` fait la même chose).
 *   · ÉCRITURE : client par défaut @prisma/client (PostgreSQL, schéma
 *                canonique prisma/schema.prisma). En mode apply, ce script
 *                régénère d'abord le client canonique pour éviter tout
 *                client périmé.
 *
 * ORDRE D'INSERTION (respect des FK) :
 *   users → weddings (cover_media_id à NULL) → media → UPDATE covers →
 *   wedding_members → program → guests → invitations → ai_messages
 *
 * IDEMPOTENCE : upsert par `id` — le script peut être relancé sans dupliquer.
 *
 * USAGE :
 *   # Lecture seule : compte les lignes source (aucune écriture) —
 *   # exécutable partout, y compris sans PostgreSQL :
 *   bun run db:migrate:from-sqlite -- --dry-run
 *
 *   # Migration réelle (sur le VPS, PostgreSQL démarré, migrations appliquées) :
 *   DATABASE_URL="postgresql://…" bun run db:migrate:from-sqlite
 *
 *   # Options :
 *   --sqlite-url file:/chemin/vers/custom.db   # source autre que le .env local
 *   --force                                    # accepte une cible PostgreSQL non vide
 *
 * PRÉ-REQUIS (mode apply) : `prisma migrate deploy` déjà exécuté sur la cible
 * (docker compose : le service `migrate` le fait avant le démarrage de `app`).
 * ============================================================================
 */

import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { $ } from "bun";

import { PrismaClient as PgClient } from "@prisma/client";

const PROJECT_ROOT = path.resolve(import.meta.dir, "..");
const SQLITE_CLIENT_DIR = path.join(PROJECT_ROOT, "prisma", "generated-sqlite");
const SQLITE_SCHEMA = path.join(PROJECT_ROOT, "prisma", "schema.sqlite.prisma");

// ─── Arguments ───────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const DRY_RUN = argv.includes("--dry-run");
const FORCE = argv.includes("--force");
const sqliteUrlArgIndex = argv.indexOf("--sqlite-url");
const SQLITE_URL =
  sqliteUrlArgIndex >= 0
    ? argv[sqliteUrlArgIndex + 1]
    : process.env.DATABASE_URL?.startsWith("file:")
      ? process.env.DATABASE_URL
      : `file:${path.join(PROJECT_ROOT, "db", "custom.db")}`;

function log(step: string, message: string) {
  console.log(`[${step}] ${message}`);
}

/**
 * Génère le client SQLite isolé s'il n'existe pas encore.
 *
 * NB : le CLI Prisma 6 n'accepte plus `--output` sur `prisma generate`. On
 * injecte donc l'`output` dans une copie TEMPORAIRE du schéma SQLite (la
 * source de vérité reste prisma/schema.sqlite.prisma), puis on supprime la
 * copie.
 */
async function ensureSqliteClient() {
  if (existsSync(path.join(SQLITE_CLIENT_DIR, "index.js"))) return;
  log("setup", "Génération du client SQLite isolé (prisma/generated-sqlite)…");
  const schemaSource = await Bun.file(SQLITE_SCHEMA).text();
  const schemaWithOutput = schemaSource.replace(
    /generator client \{([^}]*)\}/,
    `generator client {$1\n  output = "${SQLITE_CLIENT_DIR}"\n}`
  );
  const tmpSchemaPath = path.join(PROJECT_ROOT, "prisma", ".schema.sqlite-client.tmp.prisma");
  await Bun.write(tmpSchemaPath, schemaWithOutput);
  try {
    await $`bunx prisma generate --schema ${tmpSchemaPath}`.quiet();
  } finally {
    rmSync(tmpSchemaPath, { force: true });
  }
}

async function main() {
  console.log("══════════════════════════════════════════════════════════════");
  console.log(" AE WEDDINGS — Migration de données SQLite → PostgreSQL");
  console.log(` Mode : ${DRY_RUN ? "DRY-RUN (lecture seule)" : "APPLY (écriture PostgreSQL)"}`);
  console.log(` Source SQLite : ${SQLITE_URL}`);
  console.log("══════════════════════════════════════════════════════════════");

  await ensureSqliteClient();

  // Client SQLite isolé — import dynamique du dossier de sortie du générateur.
  const sqliteModule: any = await import(path.join(SQLITE_CLIENT_DIR, "index.js"));
  const SqliteClient = sqliteModule.PrismaClient;
  const sqlite = new SqliteClient({ datasourceUrl: SQLITE_URL });

  // ─── LECTURE SOURCE (SQLite) ───────────────────────────────────────────────
  const source = {
    users: await sqlite.user.findMany(),
    sessions: await sqlite.session.findMany(),
    weddings: await sqlite.wedding.findMany(),
    weddingMembers: await sqlite.weddingMember.findMany(),
    media: await sqlite.media.findMany(),
    programEvents: await sqlite.programEvent.findMany(),
    guests: await sqlite.guest.findMany(),
    invitations: await sqlite.invitation.findMany(),
    aiMessages: await sqlite.aiMessage.findMany(),
  };

  const counts = {
    users: source.users.length,
    sessions: source.sessions.length,
    weddings: source.weddings.length,
    wedding_members: source.weddingMembers.length,
    media: source.media.length,
    program: source.programEvents.length,
    guests: source.guests.length,
    invitations: source.invitations.length,
    ai_messages: source.aiMessages.length,
  };
  console.log("\n[Lecture] Lignes détectées dans SQLite :");
  console.table(counts);

  const totalRows = Object.values(counts).reduce((a: number, b: number) => a + b, 0);
  if (totalRows === 0) {
    log("info", "Source vide — rien à migrer.");
    await sqlite.$disconnect();
    return;
  }

  if (DRY_RUN) {
    console.log("\n[dry-run] Aucune écriture effectuée (mode --dry-run).");
    console.log("[dry-run] Sur le VPS, relancer SANS --dry-run pour appliquer.");
    await sqlite.$disconnect();
    return;
  }

  // ─── ÉCRITURE CIBLE (PostgreSQL) ───────────────────────────────────────────
  log("setup", "Régénération du client canonique (PostgreSQL)…");
  await $`bunx prisma generate`.quiet();
  const pg = new PgClient();

  // Garde-fou : ne jamais écraser une base PostgreSQL déjà peuplée sans --force.
  const existingUsers = await pg.user.count();
  if (existingUsers > 0 && !FORCE) {
    console.error(
      `\n[abort] PostgreSQL contient déjà ${existingUsers} user(s). ` +
        "La migration est conçue pour une cible fraîchement migrée (vide).\n" +
        "         Pour upserter par-dessus (idempotent) : relancer avec --force."
    );
    await pg.$disconnect();
    await sqlite.$disconnect();
    process.exit(1);
  }

  log("1/9", `users — ${source.users.length} ligne(s)`);
  for (const u of source.users) {
    await pg.user.upsert({
      where: { id: u.id },
      update: { email: u.email, name: u.name, passwordHash: u.passwordHash, role: u.role },
      create: {
        id: u.id,
        email: u.email,
        name: u.name,
        passwordHash: u.passwordHash,
        role: u.role,
        createdAt: u.createdAt,
        updatedAt: u.updatedAt,
      },
    });
  }

  // weddings : cover_media_id posé à NULL d'abord (la ligne media n'existe pas
  // encore côté cible), puis mis à jour après l'insertion des médias.
  log("2/9", `weddings — ${source.weddings.length} ligne(s)`);
  for (const w of source.weddings) {
    await pg.wedding.upsert({
      where: { id: w.id },
      update: {
        name: w.name,
        slug: w.slug,
        date: w.date,
        location: w.location,
        venueName: w.venueName,
        mapUrl: w.mapUrl,
        whatsappContact: w.whatsappContact,
        themeConfig: w.themeConfig,
        programNotes: w.programNotes,
        status: w.status,
        suspendedAt: w.suspendedAt,
        ownerId: w.ownerId,
        // coverMediaId volontairement omis ici (passe 4)
        createdAt: w.createdAt,
        updatedAt: w.updatedAt,
      },
      create: {
        id: w.id,
        name: w.name,
        slug: w.slug,
        date: w.date,
        location: w.location,
        venueName: w.venueName,
        mapUrl: w.mapUrl,
        whatsappContact: w.whatsappContact,
        themeConfig: w.themeConfig,
        programNotes: w.programNotes,
        status: w.status,
        suspendedAt: w.suspendedAt,
        ownerId: w.ownerId,
        coverMediaId: null,
        createdAt: w.createdAt,
        updatedAt: w.updatedAt,
      },
    });
  }

  log("3/9", `media — ${source.media.length} ligne(s)`);
  for (const m of source.media) {
    await pg.media.upsert({
      where: { id: m.id },
      update: {
        weddingId: m.weddingId,
        url: m.url,
        fileName: m.fileName,
        mimeType: m.mimeType,
        fileSize: m.fileSize,
        width: m.width,
        height: m.height,
        sortOrder: m.sortOrder,
      },
      create: {
        id: m.id,
        weddingId: m.weddingId,
        url: m.url,
        fileName: m.fileName,
        mimeType: m.mimeType,
        fileSize: m.fileSize,
        width: m.width,
        height: m.height,
        sortOrder: m.sortOrder,
        createdAt: m.createdAt,
      },
    });
  }

  // Passe 4 : restauration des couvertures (FK media ↔ wedding désormais valide)
  log("4/9", "weddings.cover_media_id — restauration des couvertures");
  for (const w of source.weddings) {
    if (w.coverMediaId) {
      await pg.wedding.update({
        where: { id: w.id },
        data: { coverMediaId: w.coverMediaId },
      });
    }
  }

  log("5/9", `wedding_members — ${source.weddingMembers.length} ligne(s)`);
  for (const wm of source.weddingMembers) {
    await pg.weddingMember.upsert({
      where: { id: wm.id },
      update: { weddingId: wm.weddingId, userId: wm.userId, role: wm.role },
      create: {
        id: wm.id,
        weddingId: wm.weddingId,
        userId: wm.userId,
        role: wm.role,
      },
    });
  }

  log("6/9", `program — ${source.programEvents.length} ligne(s)`);
  for (const p of source.programEvents) {
    await pg.programEvent.upsert({
      where: { id: p.id },
      update: {
        weddingId: p.weddingId,
        time: p.time,
        title: p.title,
        description: p.description,
        sortOrder: p.sortOrder,
      },
      create: {
        id: p.id,
        weddingId: p.weddingId,
        time: p.time,
        title: p.title,
        description: p.description,
        sortOrder: p.sortOrder,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      },
    });
  }

  log("7/9", `guests — ${source.guests.length} ligne(s)`);
  for (const g of source.guests) {
    await pg.guest.upsert({
      where: { id: g.id },
      update: {
        weddingId: g.weddingId,
        name: g.name,
        email: g.email,
        rsvpStatus: g.rsvpStatus,
        tableNumber: g.tableNumber,
        dietaryReqs: g.dietaryReqs,
        guestToken: g.guestToken,
        emailSentAt: g.emailSentAt,
      },
      create: {
        id: g.id,
        weddingId: g.weddingId,
        name: g.name,
        email: g.email,
        rsvpStatus: g.rsvpStatus,
        tableNumber: g.tableNumber,
        dietaryReqs: g.dietaryReqs,
        guestToken: g.guestToken,
        emailSentAt: g.emailSentAt,
        createdAt: g.createdAt,
        updatedAt: g.updatedAt,
      },
    });
  }

  log("8/9", `invitations — ${source.invitations.length} ligne(s)`);
  for (const i of source.invitations) {
    await pg.invitation.upsert({
      where: { id: i.id },
      update: {
        weddingId: i.weddingId,
        title: i.title,
        htmlContent: i.htmlContent,
        designMeta: i.designMeta,
        isPrimary: i.isPrimary,
      },
      create: {
        id: i.id,
        weddingId: i.weddingId,
        title: i.title,
        htmlContent: i.htmlContent,
        designMeta: i.designMeta,
        isPrimary: i.isPrimary,
        createdAt: i.createdAt,
        updatedAt: i.updatedAt,
      },
    });
  }

  log("9/9", `ai_messages — ${source.aiMessages.length} ligne(s)`);
  for (const a of source.aiMessages) {
    await pg.aiMessage.upsert({
      where: { id: a.id },
      update: { weddingId: a.weddingId, role: a.role, content: a.content, toolName: a.toolName },
      create: {
        id: a.id,
        weddingId: a.weddingId,
        role: a.role,
        content: a.content,
        toolName: a.toolName,
        createdAt: a.createdAt,
      },
    });
  }

  // ─── VÉRIFICATION ──────────────────────────────────────────────────────────
  const target = {
    users: await pg.user.count(),
    sessions: await pg.session.count(),
    weddings: await pg.wedding.count(),
    wedding_members: await pg.weddingMember.count(),
    media: await pg.media.count(),
    program: await pg.programEvent.count(),
    guests: await pg.guest.count(),
    invitations: await pg.invitation.count(),
    ai_messages: await pg.aiMessage.count(),
  };
  console.log("\n[Vérification] Source → Cible :");
  for (const key of Object.keys(counts) as (keyof typeof counts)[]) {
    const ok = counts[key] === target[key] ? "OK" : "ÉCART";
    console.log(
      `  ${key.padEnd(16)} ${String(counts[key]).padStart(5)} → ${String(target[key]).padStart(5)}  ${ok}`
    );
  }

  await pg.$disconnect();
  await sqlite.$disconnect();
  console.log("\n[done] Migration des données terminée.");
  console.log("[next] Lancer `bun prisma/seed.ts` si le super admin doit être (re)créé.");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("\n[fatal] Échec de la migration :", error);
    process.exit(1);
  });
