/**
 * AE WEDDINGS — Migration des invités orphelins vers le modèle Household
 * (Phase 7.5 — Étape 2)
 * ============================================================================
 *
 * Rôle : rattacher les invités créés AVANT l'introduction du modèle Household
 * (guests.household_id IS NULL — « orphelins ») à des foyers, selon une
 * heuristique de regroupement par nom de famille.
 *
 * HEURISTIQUE DE REGROUPEMENT (dans un même mariage/tenant) :
 *   · clé de famille = DERNIER mot du nom (ex. "Jean Dupont" → "dupont"),
 *     normalisée (minuscules + accents supprimés, cf. normalizeToken) ;
 *   · les orphelins partageant la même clé → 1 foyer ;
 *   · le foyer est nommé d'après la famille du premier invité CHRONOLOGIQUE
 *     (ex. "Dupont") pour un groupe de plusieurs ;
 *   · un orphelin seul → foyer de 1 personne nommé avec son NOM COMPLET
 *     (ex. "Paul Martin") ;
 *   · le premier invité chronologique du foyer devient isPrimary = true
 *     (l'invariant « exactement un principal par foyer » est appliqué après
 *     écriture — cf. ensureSinglePrimary) ;
 *   · l'ordre chronologique est (createdAt asc, name, id) — déterministe.
 *
 * IDEMPOTENCE :
 *   · seuls les orphelins sont traités : un invité déjà rattaché n'est jamais
 *     retouché → relancer le script ne duplique rien ;
 *   · un groupe est RATTACHÉ au foyer existant plutôt qu'édité en duplicata
 *     quand une correspondance existe, testée en 3 niveaux :
 *     nom exact (« Rossi »), alias « Famille Rossi » (convention dashboard/IA),
 *     ou clé de famille du foyer (dernier mot normalisé de son nom — couvre
 *     les foyers nommés au nom complet, ex. « Paul Martin », dont la famille
 *     réapparaît plus tard).
 *
 * ISOLATION : le regroupement est calculé PAR MARIAGE — deux invités
 * homonymes de tenants différents ne fusionnent jamais.
 *
 * ARCHITECTURE : la logique vit ICI (module testable offline, importé par
 * tests/households/migration-script.test.ts) et le CLI
 * scripts/migrate-guests-to-households.ts n'est qu'un wrapper d'exécution.
 * Ce module n'importe PAS "@/lib/tenancy" / "@/lib/db" (chaîne next/headers
 * indisponible hors Next) : le client Prisma est INJECTÉ — le script lui
 * passe le client PostgreSQL (VPS) ou SQLite (dev), les tests le client
 * de la base dédiée.
 * ============================================================================
 */

import type { Prisma, PrismaClient } from "@prisma/client";

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

/** Champs minimaux requis pour le calcul (le reste est ignoré). */
export type GuestLike = {
  id: string;
  name: string;
  createdAt: Date;
};

/** Un regroupement calculé (pure function — aucune écriture). */
export type MigrationPlanGroup = {
  /** Clé de famille normalisée (ex. "dupont"). */
  familyKey: string;
  /** Nom de foyer calculé ("Dupont" ou nom complet pour un invité seul). */
  householdName: string;
  /** Membres du groupe, triés chronologiquement. */
  guests: GuestLike[];
};

/** Rapport détaillé par mariage (affiché par le CLI, lu par les tests). */
export type WeddingMigrationReport = {
  weddingId: string;
  weddingName: string;
  orphanCount: number;
  groups: {
    /** Id du foyer cible (null si le foyer serait créé en dry-run). */
    householdId: string | null;
    householdName: string;
    /** true si les orphelins sont rattachés à un foyer EXISTANT. */
    matchedExisting: boolean;
    guestNames: string[];
    /** Invité qui porte le flag isPrimary après l'opération. */
    primaryName: string | null;
  }[];
  createdHouseholds: number;
  assignedGuests: number;
};

export type HouseholdMigrationReport = {
  dryRun: boolean;
  weddings: WeddingMigrationReport[];
  totals: { createdHouseholds: number; assignedGuests: number };
};

/**
 * Sous-ensemble du client Prisma utilisé par la migration : permet d'injecter
 * n'importe quelle instance (@prisma/client généré SQLite OU PostgreSQL) sans
 * dépendre du moteur — le script passe le client PostgreSQL (VPS) ou SQLite
 * (dev), les tests le client de la base dédiée Vitest.
 */
export type MigrationPrismaClient = Pick<
  PrismaClient,
  "wedding" | "guest" | "household" | "$transaction"
>;

// ─────────────────────────────────────────────────────────────────────────────
// Helpers de normalisation (standalone — hors Next, cf. en-tête)
// ─────────────────────────────────────────────────────────────────────────────

/** Dernier mot du nom = nom de famille (ex. "Jean-Marie Dupont" → "Dupont"). */
export function extractFamilyToken(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : "";
}

/** Normalisation pour comparaison : minuscules + accents supprimés. */
export function normalizeToken(token: string): string {
  return token
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

// ─────────────────────────────────────────────────────────────────────────────
// Pure function — calcul du plan de regroupement (aucune écriture)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Regroupe les orphelins par clé de famille, triés chronologiquement.
 * L'ordre des groupes suit l'apparition du premier membre (chronologique).
 */
export function computeMigrationPlan(orphans: GuestLike[]): MigrationPlanGroup[] {
  const sorted = [...orphans].sort((a, b) => {
    const delta = a.createdAt.getTime() - b.createdAt.getTime();
    if (delta !== 0) return delta;
    const byName = a.name.localeCompare(b.name, "fr");
    if (byName !== 0) return byName;
    return a.id.localeCompare(b.id);
  });

  const buckets = new Map<string, GuestLike[]>();
  for (const guest of sorted) {
    const family = extractFamilyToken(guest.name);
    const key = normalizeToken(family) || normalizeToken(guest.name);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(guest);
    else buckets.set(key, [guest]);
  }

  return [...buckets.entries()].map(([familyKey, guests]) => ({
    familyKey,
    // Groupe multiple → nom de famille brut du premier invité chronologique ;
    // invité seul → nom complet (règle Étape 2 de la spécification).
    householdName:
      guests.length > 1
        ? extractFamilyToken(guests[0].name) || guests[0].name
        : guests[0].name,
    guests,
  }));
}

// ─────────────────────────────────────────────────────────────────────────────
// Écriture — migration par mariage, transaction par tenant
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Invariant « exactement UN invité principal par foyer » :
 *  · 0 principal → le premier invité chronologique du foyer est promu ;
 *  · plusieurs → le premier chronologique conservé, les autres rétrogradés.
 */
async function ensureSinglePrimary(
  tx: Prisma.TransactionClient,
  householdId: string
): Promise<string | null> {
  const members = await tx.guest.findMany({
    where: { householdId },
    orderBy: [{ createdAt: "asc" }, { name: "asc" }],
  });

  const primaries = members.filter((m) => m.isPrimary === true);
  if (primaries.length === 0) {
    const first = members[0];
    if (!first) return null;
    await tx.guest.update({ where: { id: first.id }, data: { isPrimary: true } });
    return first.name;
  }
  for (const extra of primaries.slice(1)) {
    await tx.guest.update({ where: { id: extra.id }, data: { isPrimary: false } });
  }
  return primaries[0].name;
}

/**
 * Migration principale : parcourt les mariages, regroupe les orphelins et
 * crée/rattache les foyers. `dryRun` calcule et rapporte SANS écrire.
 */
export async function migrateGuestsToHouseholds(
  client: MigrationPrismaClient,
  options: { dryRun?: boolean; weddingId?: string } = {}
): Promise<HouseholdMigrationReport> {
  const dryRun = options.dryRun === true;

  const weddings = await client.wedding.findMany({
    where: options.weddingId ? { id: options.weddingId } : {},
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
  });

  const report: HouseholdMigrationReport = {
    dryRun,
    weddings: [],
    totals: { createdHouseholds: 0, assignedGuests: 0 },
  };

  for (const wedding of weddings) {
    // Orphelins uniquement (householdId null) → pilier d'idempotence n°1.
    const orphans = await client.guest.findMany({
      where: { weddingId: wedding.id, householdId: null },
      select: { id: true, name: true, createdAt: true },
      orderBy: [{ createdAt: "asc" }, { name: "asc" }],
    });

    const plan = computeMigrationPlan(orphans);
    const existing = await client.household.findMany({
      where: { weddingId: wedding.id },
      select: { id: true, name: true },
    });

    const wReport: WeddingMigrationReport = {
      weddingId: wedding.id,
      weddingName: wedding.name,
      orphanCount: orphans.length,
      groups: [],
      createdHouseholds: 0,
      assignedGuests: 0,
    };

    for (const group of plan) {
      // Pilier d'idempotence n°2 : rattacher à un foyer existant quand le
      // nom correspond — correspondance en 3 niveaux, du plus précis au plus
      // tolérant (jamais ACROSS tenants : `existing` est scopé au mariage) :
      //   1. nom de foyer identique (ex. groupe "Rossi" ↔ foyer "Rossi") ;
      //   2. convention « Famille {clé} » du dashboard/IA
      //      (ex. groupe "Rossi" ↔ foyer "Famille Rossi") ;
      //   3. clé de famille du foyer (dernier mot normalisé de son nom)
      //      (ex. nouvel orphelin "Claire Rossi" → foyer "Rossi", ou foyer
      //      "Paul Martin" issu d'un run précédent). Couvre le cas de
      //      l'invité SEUL nommé par son nom complet, dont la famille
      //      réapparaît plus tard.
      const normalizedTarget = normalizeToken(group.householdName);
      const familleAlias = `famille ${group.familyKey}`;
      const match =
        existing.find((h) => normalizeToken(h.name) === normalizedTarget) ??
        existing.find((h) => normalizeToken(h.name) === familleAlias) ??
        existing.find((h) => {
          const key = normalizeToken(extractFamilyToken(h.name));
          return key !== "" && key === group.familyKey;
        });

      const guestNames = group.guests.map((g) => g.name);

      if (dryRun) {
        let primaryName: string | null;
        if (match) {
          const currentMembers = await client.guest.findMany({
            where: { householdId: match.id },
            orderBy: [{ createdAt: "asc" }, { name: "asc" }],
          });
          const hasPrimary = currentMembers.some((m) => m.isPrimary === true);
          primaryName = hasPrimary
            ? currentMembers.find((m) => m.isPrimary)?.name ?? null
            : group.guests[0].name;
        } else {
          primaryName = group.guests[0].name;
        }
        wReport.groups.push({
          householdId: match?.id ?? null,
          householdName: group.householdName,
          matchedExisting: match !== undefined,
          guestNames,
          primaryName,
        });
        wReport.createdHouseholds += match ? 0 : 1;
        wReport.assignedGuests += guestNames.length;
        continue;
      }

      // APPLY : une seule transaction par mariage (atomicité par tenant).
      const result = await client.$transaction(async (tx) => {
        let householdId: string;
        let created = false;

        if (match) {
          householdId = match.id;
        } else {
          const createdHousehold = await tx.household.create({
            data: { weddingId: wedding.id, name: group.householdName },
          });
          householdId = createdHousehold.id;
          created = true;
        }

        for (const guest of group.guests) {
          await tx.guest.update({
            where: { id: guest.id },
            data: { householdId },
          });
        }

        const primaryName = await ensureSinglePrimary(tx, householdId);
        return { householdId, created, primaryName };
      });

      wReport.groups.push({
        householdId: result.householdId,
        householdName: group.householdName,
        matchedExisting: !result.created,
        guestNames,
        primaryName: result.primaryName,
      });
      wReport.createdHouseholds += result.created ? 1 : 0;
      wReport.assignedGuests += guestNames.length;

      // Rend le foyer créé visible pour les groupes suivants du même run.
      if (result.created) {
        existing.push({ id: result.householdId, name: group.householdName });
      }
    }

    report.totals.createdHouseholds += wReport.createdHouseholds;
    report.totals.assignedGuests += wReport.assignedGuests;
    report.weddings.push(wReport);
  }

  return report;
}
