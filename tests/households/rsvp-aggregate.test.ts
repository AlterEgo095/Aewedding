/**
 * ÉTAPE 7.5-3c — getHouseholdRsvpStatus (agrégation RSVP à la volée)
 *
 * Comme les suites tenancy / households : LOGIQUE MÉTIER testée directement
 * (action @/lib/households + gardes @/lib/tenancy + client Prisma), aucun
 * mock de session ni HTTP. Les foyers de test sont créés en db direct avec
 * des statuts RSVP imposés.
 *
 * Couverture (5 tests) :
 *  1. partial       : 1 confirmé + 1 pending (1/1/0 sur 2)
 *  2. all_confirmed : 2 confirmés
 *  3. all_declined  : 2 déclinés
 *  4. none_confirmed : foyer VIDE (counts 0, pas de throw) + foyer 2 pending
 *  5. Isolation : manager B sur foyer A → 403 ; même foyer avec
 *     weddingId = B → 404 UNIFORME (lookup filtré, aucun leak)
 */

import { beforeAll, describe, expect, test } from "vitest";

import { db } from "@/lib/db";
import { ApiError } from "@/lib/tenancy";
import { getHouseholdRsvpStatus } from "@/lib/households";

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

/**
 * Crée un foyer + ses membres avec statuts RSVP imposés (db direct, hors
 * Server Action — la création de foyer métier est déjà couverte en 3b).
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
  });
}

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

describe("7.5-3c — getHouseholdRsvpStatus", () => {
  test("1. 1 confirmé + 1 pending → partial (confirmed 1, pending 1, declined 0, total 2)", async () => {
    const household = await createHouseholdFixture(
      fx.weddingA.id,
      "RSVP-Partial",
      ["confirmed", "pending"]
    );

    const summary = await getHouseholdRsvpStatus(
      fx.owner.id,
      fx.weddingA.id,
      household.id
    );

    expect(summary.status).toBe("partial");
    expect(summary.confirmedCount).toBe(1);
    expect(summary.pendingCount).toBe(1);
    expect(summary.declinedCount).toBe(0);
    expect(summary.totalCount).toBe(2);
  });

  test("2. 2 confirmés → all_confirmed (confirmed 2, total 2)", async () => {
    const household = await createHouseholdFixture(
      fx.weddingA.id,
      "RSVP-AllConfirmed",
      ["confirmed", "confirmed"]
    );

    const summary = await getHouseholdRsvpStatus(
      fx.owner.id,
      fx.weddingA.id,
      household.id
    );

    expect(summary.status).toBe("all_confirmed");
    expect(summary.confirmedCount).toBe(2);
    expect(summary.pendingCount).toBe(0);
    expect(summary.declinedCount).toBe(0);
    expect(summary.totalCount).toBe(2);
  });

  test("3. 2 déclinés → all_declined (declined 2, total 2)", async () => {
    const household = await createHouseholdFixture(
      fx.weddingA.id,
      "RSVP-AllDeclined",
      ["declined", "declined"]
    );

    const summary = await getHouseholdRsvpStatus(
      fx.owner.id,
      fx.weddingA.id,
      household.id
    );

    expect(summary.status).toBe("all_declined");
    expect(summary.declinedCount).toBe(2);
    expect(summary.confirmedCount).toBe(0);
    expect(summary.totalCount).toBe(2);
  });

  test("4. Foyer vide → none_confirmed, counts 0, PAS de throw + foyer 2 pending → none_confirmed", async () => {
    // Foyer sans aucun membre (création db directe) : cas valide.
    const empty = await db.household.create({
      data: { weddingId: fx.weddingA.id, name: "RSVP-Empty" },
    });

    const emptySummary = await getHouseholdRsvpStatus(
      fx.owner.id,
      fx.weddingA.id,
      empty.id
    );

    expect(emptySummary.status).toBe("none_confirmed");
    expect(emptySummary.confirmedCount).toBe(0);
    expect(emptySummary.pendingCount).toBe(0);
    expect(emptySummary.declinedCount).toBe(0);
    expect(emptySummary.totalCount).toBe(0);

    // Cas additionnel : 2 membres tous pending → none_confirmed.
    const pending = await createHouseholdFixture(
      fx.weddingA.id,
      "RSVP-Pending",
      ["pending", "pending"]
    );

    const pendingSummary = await getHouseholdRsvpStatus(
      fx.owner.id,
      fx.weddingA.id,
      pending.id
    );

    expect(pendingSummary.status).toBe("none_confirmed");
    expect(pendingSummary.pendingCount).toBe(2);
    expect(pendingSummary.totalCount).toBe(2);
  });

  test("5. Isolation : manager B → 403 sur mariage A ; 404 UNIFORME avec weddingId = B", async () => {
    const householdA = await createHouseholdFixture(
      fx.weddingA.id,
      "RSVP-Isolation",
      ["confirmed"]
    );

    // (a) userB (owner du mariage B) tente de lire via weddingA → le garde
    //     assertWeddingRead refuse (403), AVANT tout lookup.
    const err403 = await expectApiError(
      getHouseholdRsvpStatus(fx.outsider.id, fx.weddingA.id, householdA.id),
      403
    );
    expect(err403.message).toContain("Accès refusé");

    // (b) Même foyer, mais weddingId = mariage B (dont userB est owner) :
    //     le garde passe, le lookup filtré { id, weddingId: B } ne trouve
    //     RIEN → 404 uniforme « Foyer introuvable ». Aucune donnée du foyer
    //     A n'est leakée (pas de distinction inexistant / autre mariage).
    const err404 = await expectApiError(
      getHouseholdRsvpStatus(fx.outsider.id, fx.weddingB.id, householdA.id),
      404
    );
    expect(err404.message).toContain("Foyer introuvable");
  });
});
