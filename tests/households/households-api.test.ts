// ⚠️ Ce fichier est le SEUL qui mocke @/lib/auth (tests de handler HTTP).
// La logique métier est testée sans mock via loadHouseholdsWithRsvp
// (décision D5 : assertWeddingRead / assertWeddingWrite restent RÉELS —
// seul getSessionUser est remplacé, requireUser de api-helpers reste le
// code de production et appelle ce mock). Priorité d'écriture : les tests
// purs du helper passent AVANT les tests du handler avec mock.

/**
 * ÉTAPE 7.5-4a — Lecture bulk des foyers (GET /api/weddings/[weddingId]/households)
 *
 * Couverture (5 tests) :
 *  1. Helper loadHouseholdsWithRsvp (SANS mock) : nominal — foyers triés
 *     par nom, contact principal en premier, RSVP agrégé PRÉ-CALCULÉ,
 *     orphelins séparés (householdId null), champs foyer additifs remplis.
 *  2. Helper : foyer vide → guests [], RSVP none_confirmed (calculé en JS).
 *  3. Route handler GET : 200 owner — foyers + orphelins du BON tenant,
 *     aucune donnée du mariage B (isolation).
 *  4. Route handler GET : 403 cross-tenant (manager du mariage B sur A) —
 *     message « Accès refusé » (assertWeddingRead RÉEL).
 *  5. Route handler GET : 401 sans session.
 */

import { beforeAll, describe, expect, test, vi } from "vitest";

// Mock CIBLÉ : uniquement getSessionUser (couche session). Les gardes
// multi-tenant et le client Prisma restent les vrais modules de prod.
vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...actual,
    getSessionUser: vi.fn(),
  };
});

import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { loadHouseholdsWithRsvp } from "@/lib/api-helpers";
import { GET } from "@/app/api/weddings/[weddingId]/households/route";

import {
  resetTenancyData,
  seedTenancyFixtures,
  type TenancyFixtures,
} from "../tenancy/helpers";

const mockGetSessionUser = vi.mocked(getSessionUser);

let fx: TenancyFixtures;

beforeAll(async () => {
  await resetTenancyData();
  fx = await seedTenancyFixtures();
});

/** Appelle le route handler GET avec des params Next typés. */
async function callGET(weddingId: string): Promise<Response> {
  return GET(new Request(`http://localhost/api/weddings/${weddingId}/households`), {
    params: Promise.resolve({ weddingId }),
  });
}

describe("7.5-4a — loadHouseholdsWithRsvp (helper, sans mock)", () => {
  test("1. Nominal : tri par nom, principal d'abord, RSVP pré-calculé, orphelins séparés", async () => {
    // Décor en base directe — on teste UNIQUEMENT le helper de sérialisation.
    const alpha = await db.household.create({
      data: {
        weddingId: fx.weddingA.id,
        name: "Famille Alpha",
        guests: {
          create: [
            {
              weddingId: fx.weddingA.id,
              name: "Alain Alpha",
              email: "alain@alpha.test",
              rsvpStatus: "confirmed",
              isPrimary: true,
            },
            {
              weddingId: fx.weddingA.id,
              name: "Bertha Alpha",
              rsvpStatus: "pending",
            },
            {
              weddingId: fx.weddingA.id,
              name: "Célestin Alpha",
              isChild: true,
              age: 4,
            },
          ],
        },
      },
      include: { guests: true },
    });
    expect(alpha.guests).toHaveLength(3);

    await db.household.create({
      data: {
        weddingId: fx.weddingA.id,
        name: "Famille Zebra",
        guests: {
          create: {
            weddingId: fx.weddingA.id,
            name: "Zoé Zebra",
            rsvpStatus: "declined",
          },
        },
      },
    });

    const data = await loadHouseholdsWithRsvp(fx.weddingA.id);

    // Foyers triés par nom (ordre alphabétique).
    expect(data.households.map((h) => h.name)).toEqual([
      "Famille Alpha",
      "Famille Zebra",
    ]);

    // RSVP agrégé PRÉ-CALCULÉ (jamais stocké : calculé à la volée).
    const [first, second] = data.households;
    expect(first.rsvpStatus).toBe("partial"); // 1 confirmé + 2 non
    expect(second.rsvpStatus).toBe("all_declined");

    // Contact principal EN PREMIER, champs foyer additifs remplis (D3).
    expect(first.guests[0].name).toBe("Alain Alpha");
    expect(first.guests[0].isPrimary).toBe(true);
    expect(first.guests[0].rsvpStatus).toBe("confirmed");
    const celestin = first.guests.find((g) => g.name === "Célestin Alpha");
    expect(celestin?.isChild).toBe(true);
    expect(celestin?.age).toBe(4);
    expect(celestin?.isPrimary).toBe(false);

    // Orphelins séparés : uniquement les invités A sans foyer, JAMAIS B.
    expect(data.orphans.map((g) => g.id)).toEqual([fx.guestA1.id, fx.guestA2.id]);
    expect(
      data.orphans.find((g) => g.id === fx.guestB1.id)
    ).toBeUndefined();
  });

  test("2. Foyer vide : guests [], RSVP none_confirmed, orphelins intacts", async () => {
    const orphansBefore = (await loadHouseholdsWithRsvp(fx.weddingA.id))
      .orphans.length;

    await db.household.create({
      data: { weddingId: fx.weddingA.id, name: "Foyer Vide API" },
    });

    const data = await loadHouseholdsWithRsvp(fx.weddingA.id);
    const empty = data.households.find((h) => h.name === "Foyer Vide API");
    expect(empty).toBeDefined();
    expect(empty!.guests).toEqual([]);
    // Foyer vide = aucune confirmation → none_confirmed (calcul en JS).
    expect(empty!.rsvpStatus).toBe("none_confirmed");

    // Les autres foyers et orphelins ne bougent pas.
    expect(data.households).toHaveLength(3); // Alpha, Zebra, Vide
    expect(data.orphans).toHaveLength(orphansBefore);
  });
});

describe("7.5-4a — GET /api/weddings/[weddingId]/households (handler, session mockée)", () => {
  test("3. 200 owner : foyers + orphelins du BON tenant, zéro donnée du mariage B", async () => {
    // Foyer du mariage B (existe — ne doit JAMAIS apparaître pour A).
    await db.household.create({
      data: {
        weddingId: fx.weddingB.id,
        name: "Famille SecretsB",
        guests: {
          create: { weddingId: fx.weddingB.id, name: "Helena SecretsB" },
        },
      },
    });

    mockGetSessionUser.mockResolvedValue({
      id: fx.owner.id,
      email: "olga-owner@test.local",
      name: null,
      role: "manager",
    });

    const res = await callGET(fx.weddingA.id);
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      households: { name: string; rsvpStatus: string; guests: unknown[] }[];
      orphans: { id: string }[];
    };

    // Isolation : uniquement les foyers du mariage A (tri par nom).
    const names = body.households.map((h) => h.name);
    expect(names).toContain("Famille Alpha");
    expect(names).toContain("Famille Zebra");
    expect(names).toContain("Foyer Vide API");
    expect(names).not.toContain("Famille SecretsB");

    // RSVP pré-calculé dans le payload HTTP.
    const alpha = body.households.find((h) => h.name === "Famille Alpha");
    expect(alpha?.rsvpStatus).toBe("partial");
    expect(alpha?.guests.length).toBe(3);

    // Orphelins : ceux de A uniquement.
    const orphanIds = body.orphans.map((g) => g.id);
    expect(orphanIds).toContain(fx.guestA1.id);
    expect(orphanIds).not.toContain(fx.guestB1.id);
  });

  test("4. 403 cross-tenant : le manager du mariage B ne voit pas A (garde RÉEL)", async () => {
    mockGetSessionUser.mockResolvedValue({
      id: fx.outsider.id,
      email: "hors-tenant@test.local",
      name: null,
      role: "manager",
    });

    const res = await callGET(fx.weddingA.id);
    expect(res.status).toBe(403);

    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain("Accès refusé");
  });

  test("5. 401 sans session", async () => {
    mockGetSessionUser.mockResolvedValue(null);

    const res = await callGET(fx.weddingA.id);
    expect(res.status).toBe(401);

    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain("Session");
  });
});
