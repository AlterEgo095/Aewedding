/**
 * ÉTAPE 7.5-4a — Server Actions addGuestToHousehold + deleteHousehold
 *
 * Comme les suites 7.5-3b/3e : on teste la LOGIQUE MÉTIER (actions
 * @/lib/households + gardes @/lib/tenancy + client Prisma), pas les route
 * handlers Next (aucun mock HTTP, aucun mock de session). L'identité est
 * passée explicitement via les fixtures users.
 *
 * NB : les tests du helper bulk `loadHouseholdsWithRsvp` vivent dans
 * households-api.test.ts (sans mock non plus — cf. décision D5).
 *
 * Couverture (8 tests) :
 *  1. addGuest nominal : GuestDTO complet (isPrimary FORCÉ false,
 *     guestToken généré par le défaut Prisma — assertion P1), membre
 *     enfant isChild/age honorés, email du foyer inchangé.
 *  2. addGuest 403 outsider + état base inchangé (aucun « Intrus »).
 *  3. addGuest 404 UNIFORME (foyer du mariage B référencé avec A) + B
 *     intact, A intact.
 *  4. addGuest 400 payload invalide (nom vide / householdId non-cuid) —
 *     aucune écriture.
 *  5. deleteHousehold nominal : deletedGuestCount=3, cascade membres,
 *     orphelins A et invités B intacts.
 *  6. deleteHousehold foyer VIDE : count=0, aucun throw (cas limite
 *     délibéré), foyer supprimé.
 *  7. deleteHousehold 403 outsider + foyer et membres intacts.
 *  8. deleteHousehold 404 uniforme + foyer B et son membre intacts.
 *
 * Tous les tests 403/404 vérifient l'ÉTAT DE LA BASE après le throw
 * (compteurs, membres) — pas seulement l'erreur levée.
 */

import { beforeAll, describe, expect, test } from "vitest";

import { db } from "@/lib/db";
import { ApiError } from "@/lib/tenancy";
import {
  addGuestToHousehold,
  createHouseholdWithGuests,
  deleteHousehold,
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

describe("7.5-4a — addGuestToHousehold", () => {
  test("1. Nominal : isPrimary forcé false, guestToken généré (P1), isChild/age honorés", async () => {
    const household = await createHouseholdWithGuests(
      fx.owner.id,
      fx.weddingA.id,
      {
        name: "Famille Ajout",
        guests: [
          { name: "Jean Ajout", email: "jean@ajout.test" },
          { name: "Marie Ajout" },
        ],
      }
    );

    // Ajout nominal d'un invité adulte.
    const added = await addGuestToHousehold(
      fx.owner.id,
      fx.weddingA.id,
      household.id,
      { name: "Camille Nouvelle", email: "camille@ajout.test" }
    );

    // DTO : identité + invariants foyer.
    expect(added.name).toBe("Camille Nouvelle");
    expect(added.email).toBe("camille@ajout.test");
    expect(added.rsvpStatus).toBe("pending");
    expect(added.isPrimary).toBe(false); // FORCÉ — jamais contact via l'ajout
    expect(added.isChild).toBe(false);
    // P1 : guestToken possède un défaut Prisma (uuid) — l'action ne le
    // génère pas, mais le lien d'invitation doit EXISTER.
    expect(added.guestToken).toBeTruthy();
    expect(added.guestToken.length).toBeGreaterThan(10);

    // État en base : membre rattaché, email du foyer INCHANGÉ.
    const members = await db.guest.findMany({
      where: { householdId: household.id },
      orderBy: { createdAt: "asc" },
    });
    expect(members).toHaveLength(3);
    const camille = members.find((g) => g.name === "Camille Nouvelle");
    expect(camille?.householdId).toBe(household.id);
    expect(camille?.isPrimary).toBe(false);
    expect(camille?.isChild).toBe(false);
    expect(camille?.guestToken.length).toBeGreaterThan(10);

    const householdRow = await db.household.findUnique({
      where: { id: household.id },
    });
    expect(householdRow?.email).toBe("jean@ajout.test"); // inchangé

    // Ajout d'un membre ENFANT : isChild + age honorés, toujours non-primary.
    const child = await addGuestToHousehold(
      fx.owner.id,
      fx.weddingA.id,
      household.id,
      { name: "Léo Petit", isChild: true, age: 6 }
    );
    expect(child.isChild).toBe(true);
    expect(child.age).toBe(6);
    expect(child.isPrimary).toBe(false);
    expect(child.guestToken).toBeTruthy();

    const membersAfter = await db.guest.findMany({
      where: { householdId: household.id },
    });
    expect(membersAfter).toHaveLength(4);
    const leo = membersAfter.find((g) => g.name === "Léo Petit");
    expect(leo?.isChild).toBe(true);
    expect(leo?.age).toBe(6);
    expect(leo?.isPrimary).toBe(false);
  });

  test("2. 403 outsider + état base inchangé", async () => {
    // Réutilise le foyer créé au test 1 (exécution séquentielle du fichier).
    const household = await db.household.findFirst({
      where: { weddingId: fx.weddingA.id, name: "Famille Ajout" },
      include: { guests: true },
    });
    expect(household).not.toBeNull();
    const membersBefore = household!.guests.length;

    const guestsBefore = await db.guest.count();

    const error = await expectApiError(
      addGuestToHousehold(
        fx.outsider.id,
        fx.weddingA.id,
        household!.id,
        { name: "Jean Intrus" }
      ),
      403
    );
    expect(error.message).toContain("Accès refusé");

    // État de la base : AUCUNE trace de l'intrus, effectifs intacts.
    expect(await db.guest.count()).toBe(guestsBefore);
    expect(
      await db.guest.count({ where: { name: "Jean Intrus" } })
    ).toBe(0);
    const membersAfter = await db.guest.findMany({
      where: { householdId: household!.id },
    });
    expect(membersAfter).toHaveLength(membersBefore);
  });

  test("3. 404 uniforme : foyer du mariage B référencé avec weddingId A + B intact", async () => {
    // Foyer du mariage B (créé directement en base — décor de test).
    const householdB = await db.household.create({
      data: {
        weddingId: fx.weddingB.id,
        name: "Famille SecretsB",
        guests: {
          create: {
            weddingId: fx.weddingB.id,
            name: "Helena Cross",
          },
        },
      },
      include: { guests: true },
    });
    expect(householdB.guests).toHaveLength(1);

    const error = await expectApiError(
      addGuestToHousehold(fx.owner.id, fx.weddingA.id, householdB.id, {
        name: "Camille Cross",
      }),
      404
    );
    expect(error.message).toBe("Foyer introuvable.");

    // B intact : le foyer et son membre n'ont pas bougé.
    const bAfter = await db.household.findUnique({
      where: { id: householdB.id },
      include: { guests: true },
    });
    expect(bAfter).not.toBeNull();
    expect(bAfter!.guests).toHaveLength(1);
    expect(
      await db.guest.count({ where: { name: "Camille Cross" } })
    ).toBe(0);
  });

  test("4. 400 payload invalide : nom vide, householdId non-cuid — aucune écriture", async () => {
    const household = await db.household.findFirst({
      where: { weddingId: fx.weddingA.id, name: "Famille Ajout" },
    });
    expect(household).not.toBeNull();
    const guestsBefore = await db.guest.count();

    // Nom vide (message Zod du guestSchema).
    const error = await expectApiError(
      addGuestToHousehold(fx.owner.id, fx.weddingA.id, household!.id, {
        name: "",
      }),
      400
    );
    expect(error.message).toContain("nom de l'invité");

    // householdId invalide (non-cuid) — le MÊME safeParse refuse (D4).
    await expectApiError(
      addGuestToHousehold(fx.owner.id, fx.weddingA.id, "pas-un-cuid", {
        name: "Valide Néanmoins Refusé",
      }),
      400
    );

    // Aucune écriture : compteurs intacts.
    expect(await db.guest.count()).toBe(guestsBefore);
    expect(
      await db.guest.count({ where: { name: "Valide Néanmoins Refusé" } })
    ).toBe(0);
  });
});

describe("7.5-4a — deleteHousehold", () => {
  test("5. Nominal : deletedGuestCount=3, cascade membres, A-orphelins et B intacts", async () => {
    const household = await createHouseholdWithGuests(
      fx.owner.id,
      fx.weddingA.id,
      {
        name: "Famille Suppr",
        guests: [
          { name: "Un Suppr" },
          { name: "Deux Suppr" },
          { name: "Trois Suppr", isChild: true, age: 5 },
        ],
      }
    );

    // Repères d'isolation : orphelins A (fixtures) et invité B doivent
    // survivre à la suppression.
    expect(await db.guest.count({ where: { id: fx.guestA1.id } })).toBe(1);
    expect(await db.guest.count({ where: { id: fx.guestB1.id } })).toBe(1);
    const guestsBefore = await db.guest.count();

    const result = await deleteHousehold(
      fx.owner.id,
      fx.weddingA.id,
      household.id
    );
    expect(result).toEqual({ deletedGuestCount: 3 });

    // Cascade : foyer + ses 3 membres disparus.
    expect(
      await db.household.count({ where: { id: household.id } })
    ).toBe(0);
    expect(
      await db.guest.count({ where: { householdId: household.id } })
    ).toBe(0);
    expect(await db.guest.count()).toBe(guestsBefore - 3);

    // Autres tenants intacts : orphelins A + invité B toujours là.
    expect(await db.guest.count({ where: { id: fx.guestA1.id } })).toBe(1);
    expect(await db.guest.count({ where: { id: fx.guestA2.id } })).toBe(1);
    expect(await db.guest.count({ where: { id: fx.guestB1.id } })).toBe(1);
  });

  test("6. Foyer vide : deletedGuestCount=0, aucun throw, foyer supprimé", async () => {
    // Cas limite DÉLIBÉRÉ : un foyer sans membre se supprime sans erreur.
    const empty = await db.household.create({
      data: { weddingId: fx.weddingA.id, name: "Foyer Vide" },
    });

    const result = await deleteHousehold(
      fx.owner.id,
      fx.weddingA.id,
      empty.id
    );
    expect(result).toEqual({ deletedGuestCount: 0 });
    expect(await db.household.count({ where: { id: empty.id } })).toBe(0);
  });

  test("7. 403 outsider + foyer et membres intacts", async () => {
    const household = await createHouseholdWithGuests(
      fx.owner.id,
      fx.weddingA.id,
      {
        name: "Famille Resist",
        guests: [{ name: "Un Resist" }, { name: "Deux Resist" }],
      }
    );

    await expectApiError(
      deleteHousehold(fx.outsider.id, fx.weddingA.id, household.id),
      403
    );

    // État de la base : foyer ET membres intacts après le 403.
    const after = await db.household.findUnique({
      where: { id: household.id },
      include: { guests: true },
    });
    expect(after).not.toBeNull();
    expect(after!.guests).toHaveLength(2);
  });

  test("8. 404 uniforme + foyer B et son membre intacts", async () => {
    const householdB = await db.household.create({
      data: {
        weddingId: fx.weddingB.id,
        name: "Famille IntacteB",
        guests: {
          create: {
            weddingId: fx.weddingB.id,
            name: "Helena Protégée",
          },
        },
      },
      include: { guests: true },
    });
    expect(householdB.guests).toHaveLength(1);

    // L'owner du mariage A référence le foyer de B avec SON weddingId :
    // lookup filtré → 404 uniforme (aucune fuite d'existence).
    const error = await expectApiError(
      deleteHousehold(fx.owner.id, fx.weddingA.id, householdB.id),
      404
    );
    expect(error.message).toBe("Foyer introuvable.");

    // B intact : foyer + membre + invité fixture B toujours là.
    const bAfter = await db.household.findUnique({
      where: { id: householdB.id },
      include: { guests: true },
    });
    expect(bAfter).not.toBeNull();
    expect(bAfter!.guests).toHaveLength(1);
    expect(await db.guest.count({ where: { id: fx.guestB1.id } })).toBe(1);
  });
});
