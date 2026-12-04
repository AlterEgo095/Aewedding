/**
 * AE WEDDINGS — CLI : migration des invités vers les foyers (Phase 7.5 — Étape 2)
 * ============================================================================
 *
 * Wrapper d'exécution autour de src/lib/household-migration.ts (la logique
 * métier vit dans ce module — testée par tests/households/migration-script.test.ts).
 *
 * Rôle : rattacher les invités SANS foyer (household_id IS NULL) à des foyers
 * créés par heuristique de nom de famille. Idempotent : relançable sans
 * dupliquer les foyers (les invités déjà rattachés ne sont jamais retouchés).
 *
 * USAGE :
 *   # Local (dev SQLite) — plan d'exécution SANS aucune écriture :
 *   bun run db:migrate-households -- --dry-run
 *
 *   # Local — exécution réelle sur la base de dev :
 *   bun run db:migrate-households
 *
 *   # VPS (PostgreSQL, migrations déjà appliquées — cf. docs/DEPLOY-VPS.md) :
 *   DATABASE_URL="postgresql://…" bun scripts/migrate-guests-to-households.ts --dry-run
 *   DATABASE_URL="postgresql://…" bun scripts/migrate-guests-to-households.ts
 *
 *   # Cibler un seul mariage :
 *   bun run db:migrate-households -- --wedding=<weddingId>
 *
 * PRÉ-REQUIS VPS : `prisma migrate deploy` doit avoir appliqué la migration
 * 20261204185504_add_household_model (sinon PrismaClient lèvera une erreur
 * "column households does not exist" — le script s'arrête avant toute écriture).
 * ============================================================================
 */

import path from "node:path";
import { PrismaClient } from "@prisma/client";

import {
  migrateGuestsToHouseholds,
  type HouseholdMigrationReport,
} from "../src/lib/household-migration";

// ─────────────────────────────────────────────────────────────────────────────
// Arguments
// ─────────────────────────────────────────────────────────────────────────────

const argv = process.argv.slice(2);
const DRY_RUN = argv.includes("--dry-run");
const weddingArgIndex = argv.findIndex((a) => a.startsWith("--wedding="));
const WEDDING_ID =
  weddingArgIndex >= 0 ? argv[weddingArgIndex].slice("--wedding=".length) : undefined;

// ─────────────────────────────────────────────────────────────────────────────
// Affichage
// ─────────────────────────────────────────────────────────────────────────────

function log(message = "") {
  console.log(message);
}

/** Masque les credentials d'une URL PostgreSQL (ex. user:***@host/db). */
function describeTarget(url: string | undefined): string {
  if (!url) return "(DATABASE_URL non défini)";
  if (url.startsWith("file:")) return `${url} (sqlite)`;
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.username}:${parsed.password ? "***" : "***"}@${parsed.host}${parsed.pathname} (postgresql)`;
  } catch {
    return "(URL non analysable)";
  }
}

/** Affiche le rapport de migration, mariage par mariage. */
function printReport(report: HouseholdMigrationReport) {
  for (const wedding of report.weddings) {
    log(
      `Mariage « ${wedding.weddingName} » (${wedding.weddingId}) — ${wedding.orphanCount} orphelin(s)`
    );
    if (wedding.groups.length === 0) {
      log("  (aucun orphelin — rien à faire)");
      continue;
    }
    for (const group of wedding.groups) {
      const members = group.guestNames
        .map((n) => (n === group.primaryName ? `${n}*` : n))
        .join(", ");
      const origin = group.matchedExisting ? "existant" : "créé";
      log(
        `  · Foyer « ${group.householdName} » [${origin}] — ${group.guestNames.length} invité(s) : ${members} (* = principal)`
      );
    }
    log(
      `  → ${wedding.createdHouseholds} foyer(s) créé(s), ${wedding.assignedGuests} invité(s) rattaché(s)`
    );
  }
  log();
  log(
    `Totaux : ${report.totals.createdHouseholds} foyer(s) créé(s), ${report.totals.assignedGuests} invité(s) rattaché(s).`
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  log("════════════════════════════════════════════════════════════════════");
  log(" AE WEDDINGS — Migration des invités vers les foyers (Phase 7.5)");
  log("════════════════════════════════════════════════════════════════════");
  log(`Cible : ${describeTarget(process.env.DATABASE_URL)}`);
  log(`Mode  : ${DRY_RUN ? "DRY-RUN (aucune écriture)" : "APPLY (écritures en transaction)"}`);
  if (WEDDING_ID) log(`Périmètre : mariage ${WEDDING_ID}`);
  log();

  const db = new PrismaClient({ log: ["error", "warn"] });

  try {
    const report = await migrateGuestsToHouseholds(db, {
      dryRun: DRY_RUN,
      weddingId: WEDDING_ID,
    });

    if (report.weddings.length === 0) {
      log("(aucun mariage trouvé — vérifiez DATABASE_URL / périmètre)");
    }
    printReport(report);

    log();
    if (DRY_RUN) {
      log(
        "[dry-run] Aucune écriture effectuée. Relancer sans --dry-run pour appliquer."
      );
    } else {
      log("[done] Migration appliquée. Relancer est sûr (idempotent).");
    }
  } finally {
    await db.$disconnect();
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("\n[fatal] Échec de la migration :", error);
    console.error(
      "[hint] Sur le VPS : vérifier que `prisma migrate deploy` a appliqué 20261204185504_add_household_model."
    );
    process.exit(1);
  });
