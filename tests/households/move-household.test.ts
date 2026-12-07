/**
 * ÉTAPE 7.5-3d — moveHouseholdToTable (déplacement d'un foyer entier)
 *
 * Comme les suites households : LOGIQUE MÉTIER testée directement (action
 * @/lib/households + gardes @/lib/tenancy + client Prisma), aucun mock de
 * session ni HTTP. Les foyers de test sont créés via l'action métier 3b
 * (déjà couverte par sa propre suite) et les WeddingTable via db direct
 * (la création de table est couverte par les suites Phase 7).
 *
 * Couverture (5 tests) :
 *  1. Déplacement nominal : foyer de 3 membres → table 5 EXISTANTE, tous
 *     les membres portent tableNumber = 5, retour { updatedGuestCount: 3 }.
 *  2. Libération : après un placement, tableNumber null → tous les membres
 *     à null, retour { updatedGuestCount: 2 }.
 *  3. Validation Zod : 0 et 31 (hors bornes 1-30), householdId non cuid →
 *     ApiError 400, aucun membre déplacé.
 *  4. Table inexistante dans le mariage (décision d'architecture 3d —
 *     robustesse) : numéro hors du plan (aucune WeddingTable 12) → 400
 *     « Table 12 introuvable dans ce mariage. », aucun membre déplacé.
 *  5. Isolation multi-tenant : manager du mariage B sur foyer A → 403 ;
 *     foyer du mariage B référencé avec weddingId = A → 404 UNIFORME
 *     (lookup filtré, aucun leak d'existence), foyers inchangés.
 */

import { beforeAll, describe, expect, test } from "vitest";

import { db } from "@/lib/db";
import { ApiError } from "@/lib/tenancy";
import {
  createHouseholdWithGuests,
  moveHouseholdToTable,
} from "@/lib/households";

import {
  resetTenancyData,
  seedTenancyFixtures,
  type TenancyFixtures,
} from "../tenancy/helpers";

let fx: TenancyFixtures;

beforeAll(async () => {
  await resetTenancyData();
  fx = await seedTenancyFixtures();
});

/** Capture une ApiError attendue (statut vérifié précisément). */
async function expectApiError(promise: Promise<unknown>, status: number) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e
  );
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(status);
  return error as ApiError;
}

/** Crée un foyer de test via l'action métier 3b (déjà couverte). */
function createFixtureHousehold(
  userId: string,
  weddingId: string,
  name: string,
  memberCount: number
) {
  return createHouseholdWithGuests(userId, weddingId, {
    name,
    guests: Array.from({ length: memberCount }, (_, i) => ({
      name: `${name} — membre ${i + 1}`,
    })),
  });
}

describe("7.5-3d — moveHouseholdToTable", () => {
  test("1. Nominal : foyer de 3 membres → table 5 existante (updatedGuestCount: 3)", async () => {
    const hh = await createFixtureHousehold(
      fx.owner.id,
      fx.weddingA.id,
      "Famille Martin",
      3
    );
    // Table 5 existe dans le mariage A (db direct — création couverte Phase 7).
    await db.weddingTable.create({
      data: { weddingId: fx.weddingA.id, number: 5, label: "Table d'honneur" },
    });

    const result = await moveHouseholdToTable(
      fx.owner.id,
      fx.weddingA.id,
      hh.id,
      5
    );
    expect(result).toEqual({ updatedGuestCount: 3 });

    // Tous les membres du foyer sont passés à la table 5.
    const members = await db.guest.findMany({
      where: { householdId: hh.id },
    });
    expect(members).toHaveLength(3);
    for (const member of members) {
      expect(member.tableNumber).toBe(5);
    }
  });

  test("2. Libération : tableNumber null après un placement → tous à null", async () => {
    const hh = await createFixtureHousehold(
      fx.owner.id,
      fx.weddingA.id,
      "Famille Rossi",
      2
    );
    await db.weddingTable.create({
      data: { weddingId: fx.weddingA.id, number: 3 },
    });

    // Placement initial (pré-requis du test de libération).
    await moveHouseholdToTable(fx.owner.id, fx.weddingA.id, hh.id, 3);
    const placed = await db.guest.findMany({
      where: { householdId: hh.id },
    });
    for (const member of placed) {
      expect(member.tableNumber).toBe(3);
    }

    // Libération : null déplace TOUS les membres vers « sans table ».
    const result = await moveHouseholdToTable(
      fx.owner.id,
      fx.weddingA.id,
      hh.id,
      null
    );
    expect(result).toEqual({ updatedGuestCount: 2 });

    const freed = await db.guest.findMany({
      where: { householdId: hh.id },
    });
    for (const member of freed) {
      expect(member.tableNumber).toBeNull();
    }
  });

  test("3. Validation : 0 / 31 / householdId non cuid → 400, aucun déplacement", async () => {
    const hh = await createFixtureHousehold(
      fx.owner.id,
      fx.weddingA.id,
      "Famille Bernard",
      2
    );

    // Sous la borne (min 1).
    await expectApiError(
      moveHouseholdToTable(fx.owner.id, fx.weddingA.id, hh.id, 0),
      400
    );
    // Au-delà de la borne (max 30).
    await expectApiError(
      moveHouseholdToTable(fx.owner.id, fx.weddingA.id, hh.id, 31),
      400
    );
    // householdId non conforme (cuid attendu).
    await expectApiError(
      moveHouseholdToTable(fx.owner.id, fx.weddingA.id, "pas-un-cuid", 2),
      400
    );

    // La validation échoue AVANT toute écriture : rien n'a bougé.
    const members = await db.guest.findMany({
      where: { householdId: hh.id },
    });
    for (const member of members) {
      expect(member.tableNumber).toBeNull();
    }
  });

  test("4. Table inexistante dans le mariage → 400, message exact, aucun déplacement", async () => {
    const hh = await createFixtureHousehold(
      fx.owner.id,
      fx.weddingA.id,
      "Famille Petit",
      2
    );
    // Seule la table 1 existe : la 12 est hors du plan de CE mariage
    // (décision d'architecture 3d — vérification d'existence).
    await db.weddingTable.create({
      data: { weddingId: fx.weddingA.id, number: 1 },
    });

    const error = await expectApiError(
      moveHouseholdToTable(fx.owner.id, fx.weddingA.id, hh.id, 12),
      400
    );
    expect(error.message).toBe("Table 12 introuvable dans ce mariage.");

    // La transaction a avorté AVANT le updateMany : rien n'a bougé.
    const members = await db.guest.findMany({
      where: { householdId: hh.id },
    });
    for (const member of members) {
      expect(member.tableNumber).toBeNull();
    }
  });

  test("5. Isolation : manager B → 403 sur foyer A ; foyer B avec weddingId A → 404 uniforme", async () => {
    const hhA = await createFixtureHousehold(
      fx.owner.id,
      fx.weddingA.id,
      "Famille A",
      2
    );
    const hhB = await createFixtureHousehold(
      fx.outsider.id,
      fx.weddingB.id,
      "Famille B",
      2
    );

    // Manager du mariage B (hors-tenant pour A) : garde assertWeddingWrite
    // → 403 AVANT tout lookup (aucun leak de timing sur l'existence).
    const forbidden = await expectApiError(
      moveHouseholdToTable(fx.outsider.id, fx.weddingA.id, hhA.id, 2),
      403
    );
    expect(forbidden.message).toContain("Accès refusé");

    // Foyer du mariage B référencé avec weddingId = A : lookup filtré
    // {id, weddingId} → 404 UNIFORME (aucune distinction inexistant /
    // hors-tenant, aucune énumération inter-tenants).
    const notFound = await expectApiError(
      moveHouseholdToTable(fx.owner.id, fx.weddingA.id, hhB.id, 2),
      404
    );
    expect(notFound.message).toBe("Foyer introuvable.");

    // Aucun foyer n'a bougé — les gardes échouent AVANT toute écriture
    // (aucune WeddingTable n'est même nécessaire ici).
    const membersA = await db.guest.findMany({
      where: { householdId: hhA.id },
    });
    const membersB = await db.guest.findMany({
      where: { householdId: hhB.id },
    });
    for (const member of [...membersA, ...membersB]) {
      expect(member.tableNumber).toBeNull();
    }
  });
});
