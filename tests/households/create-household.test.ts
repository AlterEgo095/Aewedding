/**
 * ÉTAPE 7.5-3b — Server Action createHouseholdWithGuests
 *
 * Comme les suites tenancy / tables : on teste la LOGIQUE MÉTIER (action
 * @/lib/households + gardes @/lib/tenancy + client Prisma), pas les route
 * handlers Next (aucun mock HTTP, aucun mock de session). L'identité est
 * passée explicitement via les fixtures users.
 *
 * Couverture (4 tests) :
 *  1. Création nominale : foyer « Famille Dupont » + 3 invités → isPrimary
 *     UNIQUEMENT sur le premier, email du foyer = email du principal,
 *     guestToken générés (liens d'invitation intacts), RSVP agrégé calculé.
 *  2. Isolation : manager du mariage B tente de créer sur le mariage A →
 *     ApiError 403.
 *  3. Validation : payload invalide (nom vide / liste vide) → ApiError 400
 *     AVANT écriture.
 *  4. Cross-tenant : après chaque throw, AUCUNE donnée créée en base
 *     (compteurs inchangés, ni foyer ni invité « Intrus »).
 */

import { beforeAll, describe, expect, test } from "vitest";

import { db } from "@/lib/db";
import { ApiError } from "@/lib/tenancy";
import { createHouseholdWithGuests } from "@/lib/households";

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

const DUPONT_PAYLOAD = {
  name: "Famille Dupont",
  guests: [
    { name: "Jean Dupont", email: "jean@example.com" },
    { name: "Marie Dupont" },
    { name: "Léo Dupont", isChild: true, age: 7 },
  ],
};

describe("7.5-3b — createHouseholdWithGuests", () => {
  test("1. Création : foyer « Famille Dupont » + 3 invités, isPrimary sur le premier", async () => {
    const dto = await createHouseholdWithGuests(
      fx.owner.id,
      fx.weddingA.id,
      DUPONT_PAYLOAD
    );

    // DTO : identité du foyer, contact = membre principal, RSVP agrégé calculé.
    expect(dto.name).toBe("Famille Dupont");
    expect(dto.email).toBe("jean@example.com");
    expect(dto.guests).toHaveLength(3);
    expect(dto.rsvpStatus).toBe("none_confirmed"); // 3 pending

    // État en base : foyer rattaché au bon tenant.
    const householdRow = await db.household.findUnique({
      where: { id: dto.id },
    });
    expect(householdRow).not.toBeNull();
    expect(householdRow!.weddingId).toBe(fx.weddingA.id);
    expect(householdRow!.name).toBe("Famille Dupont");

    // Invariant isPrimary : EXACTEMENT le premier membre (Jean), pas les autres.
    const members = await db.guest.findMany({
      where: { householdId: dto.id },
      orderBy: { createdAt: "asc" },
    });
    expect(members).toHaveLength(3);

    const primaries = members.filter((g) => g.isPrimary);
    expect(primaries).toHaveLength(1);
    expect(primaries[0].name).toBe("Jean Dupont");

    const leo = members.find((g) => g.name === "Léo Dupont");
    expect(leo?.isChild).toBe(true);
    expect(leo?.age).toBe(7);
    expect(leo?.isPrimary).toBe(false);

    const marie = members.find((g) => g.name === "Marie Dupont");
    expect(marie?.isPrimary).toBe(false);
    expect(marie?.isChild).toBe(false);

    // Liens d'invitation : chaque invité possède son guestToken (défaut Prisma).
    for (const member of members) {
      expect(member.guestToken.length).toBeGreaterThan(10);
    }
  });

  test("2. Isolation : le manager du mariage B ne peut pas créer sur le mariage A", async () => {
    // fx.outsider = owner du mariage B UNIQUEMENT (hors-tenant pour A).
    const error = await expectApiError(
      createHouseholdWithGuests(fx.outsider.id, fx.weddingA.id, DUPONT_PAYLOAD),
      403
    );
    expect(error.message).toContain("Accès refusé");
  });

  test("3. Validation : payload invalide → ApiError 400 avant écriture", async () => {
    // Nom de foyer vide.
    await expectApiError(
      createHouseholdWithGuests(fx.owner.id, fx.weddingA.id, {
        name: "",
        guests: [{ name: "Jean Dupont" }],
      }),
      400
    );

    // Liste de membres vide (min 1 invité).
    await expectApiError(
      createHouseholdWithGuests(fx.owner.id, fx.weddingA.id, {
        name: "Foyer Vide",
        guests: [],
      }),
      400
    );
  });

  test("4. Cross-tenant : aucun enregistrement créé en base après un throw", async () => {
    const householdsBefore = await db.household.count();
    const guestsBefore = await db.guest.count();

    // Tentative cross-tenant (manager du mariage B → mariage A).
    await expectApiError(
      createHouseholdWithGuests(fx.outsider.id, fx.weddingA.id, {
        name: "Famille Intruse",
        guests: [{ name: "Jean Intrus" }],
      }),
      403
    );

    // Tentative de payload invalide (même utilisateur légitime).
    await expectApiError(
      createHouseholdWithGuests(fx.owner.id, fx.weddingA.id, {
        name: "",
        guests: [{ name: "Jean Intrus" }],
      }),
      400
    );

    // Aucune trace en base : compteurs inchangés, ni foyer ni invité « Intrus ».
    expect(await db.household.count()).toBe(householdsBefore);
    expect(await db.guest.count()).toBe(guestsBefore);
    expect(
      await db.household.count({ where: { name: "Famille Intruse" } })
    ).toBe(0);
    expect(await db.guest.count({ where: { name: "Jean Intrus" } })).toBe(0);
  });
});
