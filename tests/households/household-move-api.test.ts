// ⚠️ Ce fichier mocke @/lib/auth (tests de handler HTTP) — même discipline
// que households-api.test.ts : SEUL getSessionUser est remplacé, les gardes
// multi-tenant (assertWeddingWrite) et le client Prisma restent RÉELS.
//
/**
 * ÉTAPE 7.5-5 (L1) — POST /api/weddings/[weddingId]/households/[householdId]/move
 *
 * Couverture (5 tests) :
 *  1. 200 owner : déplacement foyer → TOUS les membres à la même table
 *     (assert base) + charge utile { updatedGuestCount }.
 *  2. 200 tableNumber null : libération → TOUS les membres à null (base).
 *  3. SURBOOKING 4 → cap 3 : 200 ET tableNumber réellement assigné en base
 *     (A4) — l'alerte UI est cosmétique, la Server Action agit quand même.
 *  4. 403 observer (garde assertWeddingWrite RÉEL) — base inchangée.
 *  5. 401 sans session.
 *
 * CSRF : chaque requête mutante porte le double-submit cookie + header
 * (x-csrf-token = csrf-token) — le garde assertCsrf reste le code de prod.
 */

import { beforeAll, describe, expect, test, vi } from "vitest";

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...actual,
    getSessionUser: vi.fn(),
  };
});

import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from "@/lib/csrf";
import { POST } from "@/app/api/weddings/[weddingId]/households/[householdId]/move/route";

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

/** Crée une table du plan de table directement en base (décor). */
async function seedTable(number: number, capacity: number) {
  return db.weddingTable.create({
    data: { weddingId: fx.weddingA.id, number, capacity, sortOrder: number },
  });
}

/** Crée un foyer de N membres (membre principal d'abord) et renvoie son id. */
async function seedHousehold(name: string, memberNames: string[]) {
  const created = await db.household.create({
    data: {
      weddingId: fx.weddingA.id,
      name,
      guests: {
        create: memberNames.map((memberName, index) => ({
          weddingId: fx.weddingA.id,
          name: memberName,
          isPrimary: index === 0,
        })),
      },
    },
    include: { guests: true },
  });
  return { id: created.id, guests: created.guests };
}

/** Appelle le route handler POST /move avec CSRF valide (cookie = header). */
async function callPOST(
  weddingId: string,
  householdId: string,
  tableNumber: number | null | undefined
): Promise<Response> {
  const csrfToken = "move-api-csrf-token";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Cookie": `${CSRF_COOKIE_NAME}=${csrfToken}`,
    [CSRF_HEADER_NAME]: csrfToken,
  };
  const body =
    tableNumber === undefined ? "{}" : JSON.stringify({ tableNumber });
  return POST(
    new Request(
      `http://localhost/api/weddings/${weddingId}/households/${householdId}/move`,
      { method: "POST", headers, body }
    ),
    { params: Promise.resolve({ weddingId, householdId }) }
  );
}

/** Lit tableNumber de tous les membres d'un foyer (base = vérité). */
async function memberTables(householdId: string): Promise<(number | null)[]> {
  const members = await db.guest.findMany({
    where: { householdId, weddingId: fx.weddingA.id },
    select: { tableNumber: true },
    orderBy: { createdAt: "asc" },
  });
  return members.map((m) => m.tableNumber);
}

describe("7.5-5 — POST .../households/[householdId]/move (handler, session mockée)", () => {
  test("1. 200 owner : tout le foyer à la même table (assert base) + updatedGuestCount", async () => {
    const table = await seedTable(1, 6);
    const foyer = await seedHousehold("Famille Move", [
      "Jean Move",
      "Marie Move",
      "Léo Move",
    ]);

    mockGetSessionUser.mockResolvedValue({
      id: fx.owner.id,
      email: "olga-owner@test.local",
      name: null,
      role: "manager",
    });

    const res = await callPOST(fx.weddingA.id, foyer.id, table.number);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { updatedGuestCount?: number };
    expect(body.updatedGuestCount).toBe(3);

    // A4 / invariant bloc insécable : les TROIS membres partagent la table.
    expect(await memberTables(foyer.id)).toEqual([1, 1, 1]);
  });

  test("2. 200 tableNumber null : libération → tous les membres à null (base)", async () => {
    const table = await seedTable(2, 4);
    const foyer = await seedHousehold("Famille Libère", [
      "Ana Libère",
      "Bo Libère",
    ]);
    await db.guest.updateMany({
      where: { householdId: foyer.id },
      data: { tableNumber: table.number },
    });
    expect(await memberTables(foyer.id)).toEqual([2, 2]);

    mockGetSessionUser.mockResolvedValue({
      id: fx.owner.id,
      email: "olga-owner@test.local",
      name: null,
      role: "manager",
    });

    const res = await callPOST(fx.weddingA.id, foyer.id, null);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { updatedGuestCount?: number };
    expect(body.updatedGuestCount).toBe(2);

    expect(await memberTables(foyer.id)).toEqual([null, null]);
  });

  test("3. SURBOOKING foyer de 4 → table cap 3 : 200 ET tableNumber assigné en base (A4)", async () => {
    const table = await seedTable(3, 3);
    // Table déjà pleine (3 places occupées par des orphelins non déclinés).
    await db.guest.updateMany({
      where: { id: { in: [fx.guestA1.id, fx.guestA2.id] } },
      data: { tableNumber: table.number },
    });
    const extra = await db.guest.create({
      data: { weddingId: fx.weddingA.id, name: "Occupant Supplémentaire" },
    });
    await db.guest.update({
      where: { id: extra.id },
      data: { tableNumber: table.number },
    });

    const foyer = await seedHousehold("Famille Surbook", [
      "Sur Un",
      "Sur Deux",
      "Sur Trois",
      "Sur Quatre",
    ]);

    mockGetSessionUser.mockResolvedValue({
      id: fx.owner.id,
      email: "olga-owner@test.local",
      name: null,
      role: "manager",
    });

    const res = await callPOST(fx.weddingA.id, foyer.id, table.number);
    // Décision 3d / A4 : le serveur N'AUTORISE PAS mais TOLÈRE le surbooking —
    // l'alerte est UI-only, la Server Action agit quand même.
    expect(res.status).toBe(200);
    const body = (await res.json()) as { updatedGuestCount?: number };
    expect(body.updatedGuestCount).toBe(4);

    // Preuve en base : les 4 membres SONT assignés à la table (pas seulement
    // un 200 cosmétique) — 7 occupants physiques pour 3 places.
    expect(await memberTables(foyer.id)).toEqual([3, 3, 3, 3]);
    const seated = await db.guest.count({
      where: { weddingId: fx.weddingA.id, tableNumber: table.number },
    });
    expect(seated).toBe(7);
  });

  test("4. 403 observer : garde assertWeddingWrite RÉEL, base inchangée", async () => {
    const table = await seedTable(4, 4);
    const foyer = await seedHousehold("Famille Observer", ["Obs Un", "Obs Deux"]);

    mockGetSessionUser.mockResolvedValue({
      id: fx.observer.id,
      email: "lise-observer@test.local",
      name: null,
      role: "manager",
    });

    const res = await callPOST(fx.weddingA.id, foyer.id, table.number);
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error?: string };
    // Observer = membre du mariage mais rôle lecture seule → refus de RÔLE
    // (le message cross-tenant « Accès refusé » concerne un hors-tenant).
    expect(body.error).toContain("Rôle insuffisant");

    // Aucune écriture partielle : le foyer reste non placé.
    expect(await memberTables(foyer.id)).toEqual([null, null]);
  });

  test("5. 401 sans session", async () => {
    const foyer = await seedHousehold("Famille SansSession", ["No Session"]);
    mockGetSessionUser.mockResolvedValue(null);

    const res = await callPOST(fx.weddingA.id, foyer.id, 1);
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain("Session");
  });
});
