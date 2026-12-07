/**
 * ÉTAPE 7.5-3e — SUITE TRANSVERSALE : les 3 Server Actions Phase 7.5
 * partagent les mêmes invariants d'isolation.
 *
 * Cette suite consolide la preuve finale que le modèle Household n'a
 * introduit AUCUNE faille dans l'isolation multi-tenant construite en
 * Phase 6.5 : les trois actions (`createHouseholdWithGuests`, 
 * `getHouseholdRsvpStatus`, `moveHouseholdToTable`) sont confrontées aux
 * mêmes configurations de rôle :
 *
 *   · owner / planner   → accès complet (couvert par les suites 3b/3d) ;
 *   · observer          → lecture seule, écriture REFUSÉE même sur son
 *                         propre mariage (hiérarchie observer < planner) ;
 *   · super_admin       → bypass plateforme (lit ET écrit hors tenant) ;
 *   · manager hors-tenant → 403 sur le mariage étranger ; 404 UNIFORME
 *                         quand il référence une ressource étrangère avec
 *                         son propre weddingId (aucun leak d'existence).
 *
 * Comme les suites households : LOGIQUE MÉTIER testée directement (actions
 * @/lib/households + gardes @/lib/tenancy + client Prisma), aucun mock de
 * session ni HTTP. Fixtures : tests/tenancy/helpers.ts.
 *
 * Discipline de la suite :
 *  · chaque test repart d'une base PROPRE (beforeEach reset + seed) —
 *    aucun test ne dépend de l'ordre d'exécution des autres ;
 *  · les tests de refus (1, 3, 5) vérifient IMPÉRATIVEMENT l'état de la
 *    base APRÈS le throw (compteurs, tableNumber) — pas seulement que
 *    l'erreur est levée.
 *
 * Couverture (8 tests en 4 blocs) :
 *  Bloc 1 — createHouseholdWithGuests   : tests 1-2
 *  Bloc 2 — getHouseholdRsvpStatus      : tests 3-4
 *  Bloc 3 — moveHouseholdToTable        : tests 5-6
 *  Bloc 4 — super_admin (bypass)        : tests 7-8
 */

import { beforeEach, describe, expect, test } from "vitest";

import { db } from "@/lib/db";
import { ApiError } from "@/lib/tenancy";
import {
  createHouseholdWithGuests,
  getHouseholdRsvpStatus,
  moveHouseholdToTable,
} from "@/lib/households";

import {
  resetTenancyData,
  seedTenancyFixtures,
  type TenancyFixtures,
} from "../tenancy/helpers";

let fx: TenancyFixtures;

// Chaque test crée ses propres données isolées : base vidée puis décor
// re-seedé AVANT CHAQUE test (règle de la suite transversale).
beforeEach(async () => {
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

/**
 * Crée un foyer + ses membres avec statuts RSVP imposés (db direct, hors
 * Server Action — les actions de création sont couvertes par leur propre
 * suite 3b ; ici le foyer n'est qu'une cible pour les invariants testés).
 */
async function createHouseholdFixture(
  weddingId: string,
  name: string,
  memberStatuses: string[]
) {
  return db.household.create({
    data: {
      weddingId,
      name,
      guests: {
        create: memberStatuses.map((rsvpStatus, index) => ({
          weddingId,
          name: `${name} — membre ${index + 1}`,
          rsvpStatus,
        })),
      },
    },
    include: { guests: true },
  });
}

describe("7.5-3e — suite transversale cross-tenant (3 Server Actions Foyers)", () => {
  /* ---------------------------------------------------------------- */
  /* Bloc 1 — Cross-tenant sur createHouseholdWithGuests              */
  /* ---------------------------------------------------------------- */

  test("1. Création : manager du mariage B sur mariage A → 403, 0 foyer / 0 invité créés sur A", async () => {
    // fx.outsider = owner du mariage B UNIQUEMENT (hors-tenant pour A).
    const householdsABefore = await db.household.count({
      where: { weddingId: fx.weddingA.id },
    });
    const guestsABefore = await db.guest.count({
      where: { weddingId: fx.weddingA.id },
    });

    const error = await expectApiError(
      createHouseholdWithGuests(fx.outsider.id, fx.weddingA.id, {
        name: "Famille Intruse",
        guests: [{ name: "Jean Intrus" }],
      }),
      403
    );
    expect(error.message).toContain("Accès refusé");

    // État de la base APRÈS le throw : la garde a avorté AVANT toute
    // écriture — compteurs inchangés, aucune trace « Intruse ».
    expect(
      await db.household.count({ where: { weddingId: fx.weddingA.id } })
    ).toBe(householdsABefore);
    expect(
      await db.guest.count({ where: { weddingId: fx.weddingA.id } })
    ).toBe(guestsABefore);
    expect(await db.household.count({ where: { name: "Famille Intruse" } })).toBe(0);
    expect(await db.guest.count({ where: { name: "Jean Intrus" } })).toBe(0);
  });

  test("2. Création : observer du mariage A (lecture seule) → 403, rien créé", async () => {
    // L'observer EST membre de A, mais la hiérarchie des rôles
    // (observer < planner) l'exclut de assertWeddingWrite — refus même
    // sur son PROPRE mariage. Prouve que la hiérarchie est respectée.
    // Sémantique 403 à deux niveaux (src/lib/tenancy.ts) :
    //   · non-membre        → « Accès refusé » ;
    //   · membre sous-privilégié → « Rôle insuffisant : opération réservée
    //     aux membres « planner » et au-dessus. »
    const error = await expectApiError(
      createHouseholdWithGuests(fx.observer.id, fx.weddingA.id, {
        name: "Foyer Observer",
        guests: [{ name: "Jean Observer" }],
      }),
      403
    );
    expect(error.message).toContain("Rôle insuffisant");

    // Rien n'a été créé malgré l'appartenance au tenant.
    expect(await db.household.count({ where: { name: "Foyer Observer" } })).toBe(0);
    expect(await db.guest.count({ where: { name: "Jean Observer" } })).toBe(0);
  });

  /* ---------------------------------------------------------------- */
  /* Bloc 2 — Cross-tenant sur getHouseholdRsvpStatus                 */
  /* ---------------------------------------------------------------- */

  test("3. Lecture : manager B lit le statut d'un foyer de A (weddingId = A) → 403", async () => {
    const hh = await createHouseholdFixture(
      fx.weddingA.id,
      "Famille Alpha",
      ["confirmed", "pending"]
    );

    // assertWeddingRead refuse d'emblée : aucun lookup du foyer, aucune
    // donnée de A ne peut être lue par un manager hors-tenant.
    const error = await expectApiError(
      getHouseholdRsvpStatus(fx.outsider.id, fx.weddingA.id, hh.id),
      403
    );
    expect(error.message).toContain("Accès refusé");
  });

  test("4. Lecture : foyer de A référencé avec weddingId = B → 404 uniforme, aucun leak", async () => {
    const hh = await createHouseholdFixture(
      fx.weddingA.id,
      "Famille Alpha",
      ["confirmed", "pending"]
    );

    // Le manager B est légitime sur B : le garde PASSE, mais le lookup
    // filtré { id, weddingId } rend le foyer de A invisible → 404.
    const error = await expectApiError(
      getHouseholdRsvpStatus(fx.outsider.id, fx.weddingB.id, hh.id),
      404
    );
    // Uniformité : message IDENTIQUE à « n'existe pas » ; le throw ne
    // retourne AUCUN statut partiel et ne fuite aucun identifiant/nom.
    expect(error.message).toBe("Foyer introuvable.");
    expect(error.message).not.toContain("Alpha");
  });

  /* ---------------------------------------------------------------- */
  /* Bloc 3 — Cross-tenant sur moveHouseholdToTable                   */
  /* ---------------------------------------------------------------- */

  test("5. Déplacement : manager B déplace un foyer de A → 403, tableNumber inchangés en base", async () => {
    const hh = await createHouseholdFixture(
      fx.weddingA.id,
      "Famille Bravo",
      ["pending", "pending"]
    );

    const error = await expectApiError(
      moveHouseholdToTable(fx.outsider.id, fx.weddingA.id, hh.id, 2),
      403
    );
    expect(error.message).toContain("Accès refusé");

    // État de la base APRÈS le throw : aucun tableNumber modifié.
    const members = await db.guest.findMany({
      where: { householdId: hh.id },
    });
    for (const member of members) {
      expect(member.tableNumber).toBeNull();
    }
  });

  test("6. Déplacement : foyer de A référencé avec weddingId = B → 404 uniforme, rien modifié", async () => {
    const hh = await createHouseholdFixture(
      fx.weddingA.id,
      "Famille Bravo",
      ["pending", "pending"]
    );

    // Garde passe (outsider est owner de B), lookup filtré par { id,
    // weddingId = B } → foyer de A invisible → 404 uniforme, AVANT la
    // transaction d'écriture (aucune WeddingTable n'est même consultée).
    const error = await expectApiError(
      moveHouseholdToTable(fx.outsider.id, fx.weddingB.id, hh.id, 2),
      404
    );
    expect(error.message).toBe("Foyer introuvable.");

    // Aucun tableNumber modifié en base.
    const members = await db.guest.findMany({
      where: { householdId: hh.id },
    });
    for (const member of members) {
      expect(member.tableNumber).toBeNull();
    }
  });

  /* ---------------------------------------------------------------- */
  /* Bloc 4 — super_admin : bypass plateforme                         */
  /* ---------------------------------------------------------------- */

  test("7. super_admin lit le statut d'un foyer de A → réussit (bypass plateforme)", async () => {
    const hh = await createHouseholdFixture(
      fx.weddingA.id,
      "Famille Charlie",
      ["confirmed", "pending"]
    );

    // fx.superAdmin n'est PAS membre de A : le bypass plateforme
    // (« reprendre la main ») l'autorise — le résumé agrégé est retourné.
    const summary = await getHouseholdRsvpStatus(
      fx.superAdmin.id,
      fx.weddingA.id,
      hh.id
    );
    expect(summary).toEqual({
      status: "partial",
      confirmedCount: 1,
      pendingCount: 1,
      declinedCount: 0,
      totalCount: 2,
    });
  });

  test("8. super_admin déplace un foyer de A → réussit (updatedGuestCount > 0, tableNumber modifié)", async () => {
    const hh = await createHouseholdFixture(
      fx.weddingA.id,
      "Famille Delta",
      ["pending", "pending"]
    );
    await db.weddingTable.create({
      data: { weddingId: fx.weddingA.id, number: 7, label: "Table Delta" },
    });

    const result = await moveHouseholdToTable(
      fx.superAdmin.id,
      fx.weddingA.id,
      hh.id,
      7
    );
    expect(result.updatedGuestCount).toBeGreaterThan(0);
    expect(result.updatedGuestCount).toBe(2);

    // Vérifié EN BASE : le bypass a bien appliqué le déplacement.
    const members = await db.guest.findMany({
      where: { householdId: hh.id },
    });
    for (const member of members) {
      expect(member.tableNumber).toBe(7);
    }
  });
});
