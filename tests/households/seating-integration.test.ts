/**
 * ÉTAPE 7.5-5 (L4) — Tests d'INTÉGRATION plan de table par foyers
 * (pipeline réel : action lib → base → loadHouseholdsWithRsvp →
 * groupHouseholdUnits → décision de surbooking UI)
 *
 * SANS mock : l'identité passe par les userId de fixtures (discipline lib),
 * les gardes multi-tenant restent le code de production.
 *
 * Couverture (3 tests) :
 *  1. Déplacement d'un foyer → TOUS les membres à la même table (assert
 *     base) + re-groupement : unité à la table cible, non dispersée.
 *  2. Retrait du foyer (tableNumber null) → TOUS à null (assert base) +
 *     re-groupement : unité dans le panneau « non placés ».
 *  3. SURBOOKING (A4 + D-D) : foyer de 4 (dont 1 décliné) vers table cap 3
 *     déjà pleine → le calcul UI (willOverbook) est VRAI, l'action N'EST PAS
 *     bloquée (résolution sans throw) et la base assigne quand même — la
 *     barre de remplissage recomptée montre 6 non déclinés pour 3 places.
 */

import { beforeAll, describe, expect, test } from "vitest";

import { db } from "@/lib/db";
import { moveHouseholdToTable } from "@/lib/households";
import { loadHouseholdsWithRsvp } from "@/lib/api-helpers";
import {
  groupHouseholdUnits,
  tableOccupancy,
  willOverbook,
} from "@/lib/seating-groups";
import type { TableDTO } from "@/lib/types";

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

async function seedTable(number: number, capacity: number): Promise<TableDTO> {
  const t = await db.weddingTable.create({
    data: { weddingId: fx.weddingA.id, number, capacity, sortOrder: number },
  });
  return {
    id: t.id,
    number: t.number,
    label: t.label,
    capacity: t.capacity,
    sortOrder: t.sortOrder,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

async function seedHousehold(
  name: string,
  members: { name: string; rsvpStatus: string }[]
): Promise<string> {
  const created = await db.household.create({
    data: {
      weddingId: fx.weddingA.id,
      name,
      guests: {
        create: members.map((m, index) => ({
          weddingId: fx.weddingA.id,
          name: m.name,
          rsvpStatus: m.rsvpStatus,
          isPrimary: index === 0,
        })),
      },
    },
    include: { guests: true },
  });
  return created.id;
}

/** Recharge le snapshot foyers + regroupe en unités de placement. */
async function loadUnits() {
  const response = await loadHouseholdsWithRsvp(fx.weddingA.id);
  const units = groupHouseholdUnits(response);
  // L'UI regroupe membres + orphelins en UN SEUL flux de guests (workspace).
  const allGuests = [
    ...response.households.flatMap((h) => h.guests),
    ...response.orphans,
  ];
  return { response, units, allGuests };
}

describe("7.5-5 — intégration plan de table par foyers (pipeline réel)", () => {
  test("1. Déplacement foyer → tous les membres à la même table (assert base)", async () => {
    await seedTable(1, 8);
    const householdId = await seedHousehold("Famille Intégrée", [
      { name: "Int Un", rsvpStatus: "confirmed" },
      { name: "Int Deux", rsvpStatus: "pending" },
      { name: "Int Trois", rsvpStatus: "confirmed" },
    ]);

    // Action lib RÉELLE (owner de fixtures) — jamais de mock.
    const result = await moveHouseholdToTable(
      fx.owner.id,
      fx.weddingA.id,
      householdId,
      1
    );
    expect(result.updatedGuestCount).toBe(3);

    // Base : les TROIS membres partagent la table 1 (bloc insécable).
    const members = await db.guest.findMany({
      where: { householdId, weddingId: fx.weddingA.id },
      select: { tableNumber: true },
    });
    expect(members.map((m) => m.tableNumber)).toEqual([1, 1, 1]);

    // Re-groupement : l'unité est à la table cible, non dispersée.
    const { units, allGuests } = await loadUnits();
    const unit = units.households.find((u) => u.householdId === householdId);
    expect(unit?.tableNumber).toBe(1);
    expect(unit?.dispersed).toBe(false);
    expect(tableOccupancy(allGuests, 1)).toBe(3);
  });

  test("2. Retrait foyer → tous à null + unité dans les non placés", async () => {
    const householdId = await seedHousehold("Famille Retirée", [
      { name: "R Un", rsvpStatus: "confirmed" },
      { name: "R Deux", rsvpStatus: "confirmed" },
    ]);
    await db.guest.updateMany({
      where: { householdId, weddingId: fx.weddingA.id },
      data: { tableNumber: 1 },
    });

    const result = await moveHouseholdToTable(
      fx.owner.id,
      fx.weddingA.id,
      householdId,
      null
    );
    expect(result.updatedGuestCount).toBe(2);

    // Base : TOUS les membres sont libérés.
    const members = await db.guest.findMany({
      where: { householdId, weddingId: fx.weddingA.id },
      select: { tableNumber: true },
    });
    expect(members.map((m) => m.tableNumber)).toEqual([null, null]);

    // Re-groupement : l'unité apparaît dans le panneau « non placés ».
    const { units } = await loadUnits();
    const unit = units.households.find((u) => u.householdId === householdId);
    expect(unit?.tableNumber).toBe(null);
    expect(unit?.dispersed).toBe(false);
  });

  test("3. Surbooking : alerte UI VRAIE (willOverbook) mais action NON bloquée (A4)", async () => {
    const table = await seedTable(3, 3); // cap 3
    // Table déjà PLEINE : 3 occupants non déclinés (orphelins du décor + 1).
    await db.guest.update({
      where: { id: fx.guestA1.id },
      data: { tableNumber: 3 },
    });
    await db.guest.update({
      where: { id: fx.guestA2.id },
      data: { tableNumber: 3 },
    });
    const third = await db.guest.create({
      data: { weddingId: fx.weddingA.id, name: "Occupant Trois" },
    });
    await db.guest.update({ where: { id: third.id }, data: { tableNumber: 3 } });

    // Foyer de 4 membres : 3 non déclinés (2 confirmed + 1 pending) + 1 décliné.
    const householdId = await seedHousehold("Famille Surbookée", [
      { name: "S Un", rsvpStatus: "confirmed" },
      { name: "S Deux", rsvpStatus: "pending" },
      { name: "S Trois", rsvpStatus: "confirmed" },
      { name: "S Décliné", rsvpStatus: "declined" },
    ]);

    // Pipeline UI : rechargement → regroupement → décision D-D.
    const { units, allGuests } = await loadUnits();
    const unit = units.households.find((u) => u.householdId === householdId);
    expect(unit).toBeDefined();
    expect(unit!.seatCount).toBe(3); // le décliné ne consomme PAS de place

    // Places réellement AJOUTÉES à la table (aucun membre déjà sur place).
    const alreadyThere = unit!.guests.filter(
      (g) => g.tableNumber === table.number && g.rsvpStatus !== "declined"
    ).length;
    const additionalSeats = unit!.seatCount - alreadyThere;
    expect(alreadyThere).toBe(0);
    expect(additionalSeats).toBe(3);

    // Alerte D-D : 3 occupants + 3 ajoutés = 6 > cap 3 → AlertDialog.
    expect(willOverbook(table, allGuests, additionalSeats)).toBe(true);

    // MAIS la Server Action n'est PAS bloquée (décision 3d / A4) —
    // résolution sans throw, la base assigne quand même.
    const result = await moveHouseholdToTable(
      fx.owner.id,
      fx.weddingA.id,
      householdId,
      3
    );
    expect(result.updatedGuestCount).toBe(4);

    const members = await db.guest.findMany({
      where: { householdId, weddingId: fx.weddingA.id },
      select: { tableNumber: true },
    });
    expect(members.map((m) => m.tableNumber)).toEqual([3, 3, 3, 3]);

    // Remplissage recompté : 6 non déclinés pour 3 places (barre rouge).
    const { allGuests: after } = await loadUnits();
    expect(tableOccupancy(after, 3)).toBe(6);
  });
});
