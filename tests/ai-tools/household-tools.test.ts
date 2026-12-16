/**
 * ÉTAPE 7.5-6 — Outils foyers : moveHouseholdToTable, reconcileHouseholdTables,
 * getHouseholdRsvpStatus (wrappers sur les Server Actions @/lib/households)
 *
 * Couverture (7 tests) :
 *  1. move nominal par ID : 3 membres déplacés (assert DB + data).
 *  2. move table inexistante → rapport clair + « Tables disponibles : 1, 2 ».
 *  3. move foyer inexistant (ID fantôme) → rapport clair + foyers dispo.
 *  4. reconcile : 1 foyer dispersé → reconciledHouseholds = 1 (règle A5 :
 *     la table du membre principal gagne), foyer cohérent ensuite.
 *  5. getHouseholdRsvpStatus : HouseholdRsvpSummary attendu (2 confirmés,
 *     1 en attente → partial).
 *  6. Résolution par NOM (D-B2) : householdName (trim + casse) → déplace.
 *  7. AMBIGUÏTÉ (A1) : move par nom avec 2 foyers homonymes → 409, IDs listés.
 */

import { beforeAll, describe, expect, test } from "vitest";

import { db } from "@/lib/db";
import { executeAiTool, type AiToolContext } from "@/lib/ai-tools";
import { loadWeddingSnapshot } from "@/lib/api-helpers";
import { createHouseholdWithGuests } from "@/lib/households";

import {
  resetTenancyData,
  seedTenancyFixtures,
  type TenancyFixtures,
} from "../tenancy/helpers";

let fx: TenancyFixtures;
let ctx: AiToolContext;
let dupontId: string;

beforeAll(async () => {
  await resetTenancyData();
  fx = await seedTenancyFixtures();

  const before = await loadWeddingSnapshot(fx.weddingA.id);
  if (!before) throw new Error("Snapshot weddingA manquant");
  ctx = { weddingId: fx.weddingA.id, userId: fx.owner.id, before, origin: null };

  // Tables du plan : 1 et 2 (db direct — création couverte Phase 7).
  await db.weddingTable.create({
    data: { weddingId: fx.weddingA.id, number: 1, label: "Table d'honneur", capacity: 8 },
  });
  await db.weddingTable.create({
    data: { weddingId: fx.weddingA.id, number: 2, label: "Côté amis", capacity: 4 },
  });

  // Foyer Dupont : 3 membres (via action 3b — couverte par sa propre suite).
  const dupont = await createHouseholdWithGuests(fx.owner.id, fx.weddingA.id, {
    name: "Famille Dupont",
    guests: [{ name: "Jean Dupont" }, { name: "Marie Dupont" }, { name: "Léo Dupont" }],
  });
  dupontId = dupont.id;
});

describe("7.5-6 — outils foyers (wrappers Server Actions)", () => {
  test("1. moveHouseholdToTable nominal par ID : 3 membres déplacés (assert DB)", async () => {
    const result = await executeAiTool(
      "moveHouseholdToTable",
      { householdId: dupontId, tableNumber: 2 },
      ctx
    );

    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({
      householdId: dupontId,
      tableNumber: 2,
      updatedGuestCount: 3,
    });
    expect(result.report).toContain("Famille Dupont");
    expect(result.report).toContain("table 2");

    const members = await db.guest.findMany({ where: { householdId: dupontId } });
    expect(members).toHaveLength(3);
    for (const member of members) {
      expect(member.tableNumber).toBe(2);
    }
  });

  test("2. Table inexistante → rapport clair avec suggestions (Tables disponibles)", async () => {
    const result = await executeAiTool(
      "moveHouseholdToTable",
      { householdId: dupontId, tableNumber: 12 },
      ctx
    );

    expect(result.ok).toBe(false);
    expect(result.report).toContain("Table 12 introuvable");
    expect(result.report).toContain("Tables disponibles : 1, 2");

    // Aucun membre déplacé (la Server Action a échoué avant l'updateMany).
    const members = await db.guest.findMany({ where: { householdId: dupontId } });
    for (const member of members) {
      expect(member.tableNumber).toBe(2);
    }
  });

  test("3. Foyer inexistant (ID fantôme) → rapport clair avec foyers disponibles", async () => {
    const result = await executeAiTool(
      "moveHouseholdToTable",
      { householdId: "czxfakeghostid0000000001", tableNumber: 1 },
      ctx
    );

    expect(result.ok).toBe(false);
    expect(result.report).toContain("Foyer introuvable");
    expect(result.report).toContain("Foyers disponibles : Famille Dupont");
  });

  test("4. reconcileHouseholdTables : 1 foyer dispersé → réunifié sur la table du PRIMARY (A5)", async () => {
    // Dispersion : Jean (primary) reste table 2 ; Marie déplacée table 1
    // en individuel (db direct — scénario hérité de Phase 7).
    await executeAiTool("moveHouseholdToTable", { householdId: dupontId, tableNumber: 2 }, ctx);
    const marie = await db.guest.findFirst({
      where: { householdId: dupontId, name: "Marie Dupont" },
    });
    expect(marie).not.toBeNull();
    await db.guest.update({ where: { id: marie!.id }, data: { tableNumber: 1 } });

    const result = await executeAiTool("reconcileHouseholdTables", {}, ctx);

    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({ reconciledHouseholds: 1 });
    expect(result.report).toContain("1 foyer(s) dispersé(s) réuni(s)");

    // Règle A5 : la table du membre PRINCIPAL (Jean, table 2) est la cible.
    const members = await db.guest.findMany({ where: { householdId: dupontId } });
    for (const member of members) {
      expect(member.tableNumber).toBe(2);
    }

    // Idempotent : un 2e appel ne trouve plus rien.
    const again = await executeAiTool("reconcileHouseholdTables", {}, ctx);
    expect(again.data).toMatchObject({ reconciledHouseholds: 0 });
    expect(again.report).toContain("Aucun foyer dispersé");
  });

  test("5. getHouseholdRsvpStatus par nom : HouseholdRsvpSummary attendu", async () => {
    // Statuts : Jean + Marie confirmés, Léo en attente → partial.
    const jean = await db.guest.findFirst({ where: { householdId: dupontId, name: "Jean Dupont" } });
    const marie = await db.guest.findFirst({ where: { householdId: dupontId, name: "Marie Dupont" } });
    await db.guest.update({ where: { id: jean!.id }, data: { rsvpStatus: "confirmed" } });
    await db.guest.update({ where: { id: marie!.id }, data: { rsvpStatus: "confirmed" } });

    const result = await executeAiTool(
      "getHouseholdRsvpStatus",
      { householdName: "Famille Dupont" },
      ctx
    );

    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({
      householdId: dupontId,
      householdName: "Famille Dupont",
      status: "partial",
      confirmedCount: 2,
      pendingCount: 1,
      declinedCount: 0,
      totalCount: 3,
    });
    expect(result.report).toContain("confirmation partielle");
    expect(result.report).toContain("2/3");
  });

  test("6. Résolution par nom (D-B2) : householdName trim + casse → déplacement", async () => {
    const result = await executeAiTool(
      "moveHouseholdToTable",
      { householdName: "  FAMILLE dupont ", tableNumber: 1 },
      ctx
    );

    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({ tableNumber: 1, updatedGuestCount: 3 });

    const members = await db.guest.findMany({ where: { householdId: dupontId } });
    for (const member of members) {
      expect(member.tableNumber).toBe(1);
    }
  });

  test("7. Ambiguïté (A1) : 2 foyers homonymes → 409 avec IDs dans le rapport", async () => {
    await createHouseholdWithGuests(fx.owner.id, fx.weddingA.id, {
      name: "Famille Roy",
      guests: [{ name: "Odile Roy" }],
    });
    await createHouseholdWithGuests(fx.owner.id, fx.weddingA.id, {
      name: "Famille Roy",
      guests: [{ name: "Bruno Roy" }],
    });

    const result = await executeAiTool(
      "moveHouseholdToTable",
      { householdName: "Famille Roy", tableNumber: 1 },
      ctx
    );

    expect(result.ok).toBe(false);
    expect(result.report).toContain("Ambiguïté");
    expect(result.report).toContain("Utilisez les IDs");

    const roys = await db.household.findMany({
      where: { weddingId: fx.weddingA.id, name: "Famille Roy" },
    });
    expect(roys).toHaveLength(2);
    for (const roy of roys) {
      expect(result.report).toContain(roy.id);
    }
    // Aucun déplacement n'a eu lieu.
    const odile = await db.guest.findFirst({ where: { weddingId: fx.weddingA.id, name: "Odile Roy" } });
    expect(odile?.tableNumber).toBeNull();
  });
});
