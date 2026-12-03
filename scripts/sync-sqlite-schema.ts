/**
 * AE WEDDINGS — Synchronisation du miroir SQLite (Phase 6.5 — Étape 1b)
 *
 * `prisma/schema.prisma` (PostgreSQL 16) est la SOURCE CANONIQUE.
 * Ce script régénère `prisma/schema.sqlite.prisma` — miroir de développement
 * local utilisé par `db:push` / `db:generate:sqlite` — en :
 *   1. remplaçant l'en-tête par la bannière « miroir SQLite » ;
 *   2. substituant le bloc datasource (provider postgresql → sqlite) ;
 *   3. recopiant INTACT le reste du schéma (generator, models, enums, index).
 *
 * Le résultat est DÉTERMINISTE et doit être identique à l'octet près entre
 * deux exécutions sur un schéma inchangé — `--check` vérifie ce point sans
 * écrire (utilisable en CI, comme un `prettier --check`).
 *
 * Usage :
 *   bun run db:sync-sqlite            # régénère le miroir
 *   bun run db:sync-sqlite -- --check # vérifie la synchronisation (exit 1 sinon)
 *
 * ⚠️ Ne jamais éditer `prisma/schema.sqlite.prisma` à la main : toute
 * évolution de modèle se fait dans `prisma/schema.prisma` puis sync.
 * (Règle documentée dans CONTRIBUTING.md.)
 */

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CANONICAL_PATH = path.join(ROOT, "prisma", "schema.prisma");
const TARGET_PATH = path.join(ROOT, "prisma", "schema.sqlite.prisma");

/* -------------------------------------------------------------------------
 * Séparateurs — largeurs EXACTES de la bannière historique du miroir
 * (mesurées : lignes `=` = 79 caractères, lignes `─` = 80 caractères) pour
 * garantir une génération identique à l'octet près.
 * ---------------------------------------------------------------------- */
const SEP_EQ = "// " + "=".repeat(76);
const SEP_DASH = "// " + "─".repeat(77);

/**
 * En-tête du miroir SQLite (remplace la totalité de l'en-tête du schéma
 * canonique, i.e. tout ce qui précède `generator client {`).
 */
const SQLITE_HEADER = `${SEP_EQ}
// AE WEDDINGS — MIROIR DE DÉVELOPPEMENT SQLite (NE PAS DÉPLOYER)
//
// ⚠️ FICHIER GÉNÉRÉ AUTOMATIQUEMENT — NE PAS ÉDITER MANUELLEMENT.
// Modifiez \`schema.prisma\` (source canonique PostgreSQL) puis lancez
// \`bun run db:sync-sqlite\` pour régénérer ce miroir. Toute édition
// manuelle sera écrasée à la prochaine synchronisation.
//
// Utilisé UNIQUEMENT pour :
//   · le développement local / sandbox (aucun serveur PostgreSQL requis) ;
//   · la lecture des données existantes par scripts/migrate-sqlite-to-postgres.ts
//     (qui génère lui-même le client isolé dans prisma/generated-sqlite).
//
// Commande : bun run db:push (db push sur ce schéma) · bun run db:generate:sqlite
${SEP_EQ}
//
// POLITIQUES D'ACCÈS (identiques au schéma PostgreSQL) :
//
//  1) Rôle plateforme (users.role) — accès global
//     · super_admin → voit et gère TOUT (création de mariages, assignment des
//       gestionnaires, suspension/réactivation)
//     · manager     → ne voit QUE les mariages où il figure dans wedding_members
//     · user        → aucun accès back-office
//
//  2) Tables métier (guests, invitations, media, program, ai_messages)
//     · SELECT  → membre du wedding_id parent (owner | planner | observer)
//                 ou super_admin
//     · UPDATE/DELETE → owner | planner du wedding_id parent, ou super_admin
//
//  3) Table weddings
//     · SELECT/UPDATE contenu → membre du mariage, ou super_admin
//     · PUBLIER (status draft→published) → owner | planner, ou super_admin
//     · SUSPENDRE (suspended_at) → super_admin uniquement
//
//  4) Accès PUBLIC sans compte (portail invité) — lecture seule
//     · /m/[slug]                    → weddings.slug, uniquement si
//                                      status="published" ET suspended_at IS NULL
//                                      (sinon 404)
//     · /m/[slug]/invitation/[token] → guests.guest_token vérifié ENSEMBLE avec
//                                      le slug du mariage (empêche l'usage d'un
//                                      token émis par un autre mariage)
${SEP_DASH}
// Conventions : tables et colonnes en snake_case (@@map / @map) — le nommage
// SQL est partagé à l'identique entre SQLite (dev) et PostgreSQL (prod).
${SEP_EQ}`;

/** Bloc datasource du miroir (remplace celui, PostgreSQL, du canonique). */
const SQLITE_DATASOURCE = `datasource db {
  // DÉVELOPPEMENT LOCAL uniquement (aucun serveur PostgreSQL requis).
  provider = "sqlite"
  url      = env("DATABASE_URL")
}`;

const GENERATOR_MARKER = "generator client {";
const DATASOURCE_RE = /datasource db \{[\s\S]*?\n\}/;
const CHECK_MODE = process.argv.includes("--check");

function fail(message: string): never {
  console.error(`✗ sync-sqlite-schema : ${message}`);
  process.exit(1);
}

/* ------------------------------- Lecture ------------------------------- */

const canonical = readFileSync(CANONICAL_PATH, "utf8");

// Garde-fou 1 : le canonique DOIT être le schéma PostgreSQL. Si quelqu'un a
// basculé le provider par erreur, on refuse d'écraser le miroir.
if (!canonical.includes('provider = "postgresql"')) {
  fail(
    "prisma/schema.prisma n'est pas le schéma PostgreSQL canonique " +
      '(aucun `provider = "postgresql"` trouvé) — abort.'
  );
}

// Garde-fou 2 : exactement un bloc datasource.
const datasourceCount = (canonical.match(/datasource\s+db\s*\{/g) ?? []).length;
if (datasourceCount !== 1) {
  fail(`bloc datasource attendu ×1, trouvé ×${datasourceCount}.`);
}

const markerIndex = canonical.indexOf(GENERATOR_MARKER);
if (markerIndex < 0) fail("bloc `generator client {` introuvable dans le canonique.");

/* ----------------------------- Génération ------------------------------ */

// Corps = generator + datasource + models + enums + … (copiés à l'identique),
// avec le seul datasource resubstitué.
const body = canonical.slice(markerIndex).replace(DATASOURCE_RE, SQLITE_DATASOURCE);
const generated = `${SQLITE_HEADER}\n\n${body}`;

// Garde-fou 3 : le résultat doit être cohérent (sqlite présent, postgres absent).
if (!generated.includes('provider = "sqlite"')) fail("le résultat ne contient pas `provider = \"sqlite\"`.");
if (generated.includes('provider = "postgresql"'))
  fail('le résultat contient encore `provider = "postgresql"`.');
if (!/^model\s+/m.test(generated)) fail("le résultat ne contient aucun modèle.");

/* ------------------------------- Sortie -------------------------------- */

if (CHECK_MODE) {
  const current = readFileSync(TARGET_PATH, "utf8");
  if (current === generated) {
    console.log("✓ prisma/schema.sqlite.prisma est synchronisé avec prisma/schema.prisma.");
    process.exit(0);
  }
  fail(
    "prisma/schema.sqlite.prisma est DÉSYNCHRONISÉ du canonique — " +
      "lancer `bun run db:sync-sqlite` puis committer le miroir régénéré."
  );
}

writeFileSync(TARGET_PATH, generated);
console.log(
  "✓ prisma/schema.sqlite.prisma régénéré depuis prisma/schema.prisma (canonique PostgreSQL)."
);
