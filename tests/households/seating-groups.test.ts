/**
 * ÉTAPE 7.5-5 (L3) — groupHouseholdUnits / tableOccupancy / willOverbook
 * (helper PUR de src/lib/seating-groups.ts — aucune DB, aucun mock)
 *
 * Couverture (8 tests) :
 *  1. Nominal : 2 foyers + 1 orphelin — unités complètes (cible, dispersed,
 *    allDeclined, seatCount), foyers et orphelins dans deux listes.
 *  2. Réponse vide → listes vides.
 *  3. Orphelins seuls — chaque orphelin est une unité individuelle
 *    (guestId, cible, seatCount 1 ou 0 si décliné).
 *  4. Dispersé 1/3 : primary@1 gagne (A5), dispersed = true.
 *  5. Dispersé 1/null : null compte comme une valeur → dispersed = true,
 *    cible = table du primary.
 *  6. Foyer décliné : allDeclined = true, seatCount = 0 (D-C).
 *  7. tableOccupancy : les déclinés sont HORS remplissage.
 *  8. willOverbook : vrai/faux selon capacité (alerte UI D-D).
 */

import { describe, expect, test } from "vitest";

import type { GuestDTO, HouseholdDTO } from "@/lib/types";
import {
  groupHouseholdUnits,
  tableOccupancy,
  willOverbook,
} from "@/lib/seating-groups";

/** Fabrique un GuestDTO minimal (champs obligatoires remplis). */
let guestSeq = 0;
function mkGuest(
  name: string,
  tableNumber: number | null,
  rsvpStatus: GuestDTO["rsvpStatus"] = "confirmed",
  isPrimary = false
): GuestDTO {
  guestSeq += 1;
  return {
    id: `guest-${guestSeq}`,
    name,
    email: null,
    rsvpStatus,
    tableNumber,
    dietaryReqs: null,
    guestToken: `token-${guestSeq}`,
    emailSentAt: null,
    createdAt: new Date(2026, 0, guestSeq).toISOString(),
    isPrimary,
  };
}

/** Fabrique un HouseholdDTO minimal (RSVP agrégé passé explicitement). */
function mkHousehold(
  name: string,
  guests: GuestDTO[],
  rsvpStatus: HouseholdDTO["rsvpStatus"]
): HouseholdDTO {
  return {
    id: `household-${name}`,
    name,
    email: null,
    guests,
    rsvpStatus,
    createdAt: new Date(2026, 0, 1).toISOString(),
  };
}

describe("7.5-5 — groupHouseholdUnits (pur, sans DB)", () => {
  test("1. Nominal : 2 foyers + 1 orphelin — unités complètes, listes séparées", () => {
    const dupont = mkHousehold(
      "Famille Dupont",
      [
        mkGuest("Jean Dupont", 1, "confirmed", true),
        mkGuest("Marie Dupont", 1, "pending"),
      ],
      "partial"
    );
    const martin = mkHousehold(
      "Famille Martin",
      [
        mkGuest("Paul Martin", 2, "confirmed", true),
        mkGuest("Léo Martin", 2, "declined"),
      ],
      "partial"
    );
    const orphan = mkGuest("Orphelin Solo", 3, "pending");

    const units = groupHouseholdUnits({
      households: [dupont, martin],
      orphans: [orphan],
    });

    expect(units.households).toHaveLength(2);
    expect(units.orphans).toHaveLength(1);

    const [first, second] = units.households;
    expect(first.kind).toBe("household");
    expect(first.householdId).toBe(dupont.id);
    expect(first.name).toBe("Famille Dupont");
    expect(first.rsvpStatus).toBe("partial");
    expect(first.tableNumber).toBe(1);
    expect(first.dispersed).toBe(false);
    expect(first.allDeclined).toBe(false);
    expect(first.seatCount).toBe(2);
    expect(first.guests).toHaveLength(2);

    // Martin : Léo décliné → seatCount 1 (uniquement les non déclinés).
    expect(second.tableNumber).toBe(2);
    expect(second.seatCount).toBe(1);
    expect(second.allDeclined).toBe(false);

    // Orphelin : unité individuelle, déplaçable seul.
    const [solo] = units.orphans;
    expect(solo.kind).toBe("orphan");
    expect(solo.guestId).toBe(orphan.id);
    expect(solo.name).toBe("Orphelin Solo");
    expect(solo.tableNumber).toBe(3);
    expect(solo.seatCount).toBe(1);
    expect(solo.guest).toBe(orphan);
  });

  test("2. Réponse vide → deux listes vides", () => {
    const units = groupHouseholdUnits({ households: [], orphans: [] });
    expect(units.households).toEqual([]);
    expect(units.orphans).toEqual([]);
  });

  test("3. Orphelins seuls : unités individuelles, décliné → seatCount 0", () => {
    const a = mkGuest("Orphelin A", 1, "confirmed");
    const b = mkGuest("Orphelin B", null, "declined");
    const c = mkGuest("Orphelin C", null, "pending");

    const units = groupHouseholdUnits({ households: [], orphans: [a, b, c] });

    expect(units.households).toHaveLength(0);
    expect(units.orphans).toHaveLength(3);
    expect(units.orphans.map((o) => o.name)).toEqual([
      "Orphelin A",
      "Orphelin B",
      "Orphelin C",
    ]);
    expect(units.orphans[0].tableNumber).toBe(1);
    expect(units.orphans[1].tableNumber).toBe(null);
    expect(units.orphans[1].allDeclined).toBe(true);
    expect(units.orphans[1].seatCount).toBe(0);
    expect(units.orphans[2].seatCount).toBe(1);
  });

  test("4. Dispersé 1/3 : la table du PRIMARY gagne (A5), dispersed = true", () => {
    const dispersed = mkHousehold(
      "Famille Dispersée",
      [
        mkGuest("Jean Dispersé", 1, "confirmed", true),
        mkGuest("Marie Dispersée", 3, "confirmed"),
      ],
      "all_confirmed"
    );

    const units = groupHouseholdUnits({
      households: [dispersed],
      orphans: [],
    });

    const [unit] = units.households;
    // A5 : le primary est TOUJOURS la référence, même si 3 existait.
    expect(unit.tableNumber).toBe(1);
    expect(unit.dispersed).toBe(true);
  });

  test("5. Dispersé 1/null : null compte comme une valeur, cible = primary", () => {
    const halfPlaced = mkHousehold(
      "Famille MoitiéPlacée",
      [
        mkGuest("H Primary", 1, "confirmed", true),
        mkGuest("H Libéré", null, "confirmed"),
      ],
      "all_confirmed"
    );

    const units = groupHouseholdUnits({
      households: [halfPlaced],
      orphans: [],
    });

    const [unit] = units.households;
    expect(unit.tableNumber).toBe(1);
    expect(unit.dispersed).toBe(true);
  });

  test("6. Foyer entièrement décliné : allDeclined = true, seatCount = 0 (D-C)", () => {
    const declined = mkHousehold(
      "Famille Déclinée",
      [
        mkGuest("D Un", 1, "declined", true),
        mkGuest("D Deux", 1, "declined"),
        mkGuest("D Trois", 1, "declined"),
      ],
      "all_declined"
    );

    const units = groupHouseholdUnits({
      households: [declined],
      orphans: [],
    });

    const [unit] = units.households;
    expect(unit.allDeclined).toBe(true);
    expect(unit.seatCount).toBe(0);
    // Toujours visible avec sa table (grisé, hors remplissage — pas masqué).
    expect(unit.tableNumber).toBe(1);
    expect(unit.dispersed).toBe(false);
  });

  test("7. tableOccupancy : les déclinés sont HORS remplissage (D-C)", () => {
    const guests: GuestDTO[] = [
      mkGuest("Assis A", 1, "confirmed"),
      mkGuest("Assis B", 1, "pending"),
      mkGuest("Décliné sur place", 1, "declined"),
      mkGuest("Assis ailleurs", 2, "confirmed"),
      mkGuest("Non placé", null, "confirmed"),
    ];

    expect(tableOccupancy(guests, 1)).toBe(2); // décliné exclu
    expect(tableOccupancy(guests, 2)).toBe(1);
    expect(tableOccupancy(guests, 3)).toBe(0); // table vide
    expect(tableOccupancy(guests, 4)).toBe(0); // table inconnue
  });

  test("8. willOverbook : vrai/faux selon capacité (alerte D-D, serveur tolère)", () => {
    const table = {
      id: "table-1",
      number: 1,
      label: null,
      capacity: 3,
      sortOrder: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const guests: GuestDTO[] = [
      mkGuest("Occupant 1", 1, "confirmed"),
      mkGuest("Occupant 2", 1, "pending"),
      mkGuest("Décliné", 1, "declined"), // hors remplissage
    ];

    // 2 occupants non déclinés + 1 ajouté = 3 ≤ cap 3 → PAS de surbooking.
    expect(willOverbook(table, guests, 1)).toBe(false);
    // +2 = 4 > 3 → surbooking (l'UI alerte ; le serveur assigne quand même).
    expect(willOverbook(table, guests, 2)).toBe(true);
    // Un foyer entièrement décliné (0 place consommée) ne surbook JAMAIS.
    expect(willOverbook(table, guests, 0)).toBe(false);
  });
});
