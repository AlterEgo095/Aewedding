// ⚠️ Ce fichier mocke @/lib/auth (requireUser) uniquement. Les gardes tenancy sont réelles.

/**
 * ÉTAPE 7.5-4b — Export CSV d'UN foyer (handler HTTP)
 * (GET /api/weddings/weddingId/households/householdId/export)
 *
 * Couverture HTTP (5 tests) :
 *  1. 200 owner + Content-Disposition correct + Content-Type: text/csv.
 *  2. 200 observer (lecture autorisée — assertWeddingRead).
 *  3. 403 outsider (aucun accès au mariage).
 *  4. 401 sans session.
 *  5. 404 foyer inexistant.
 *
 * Les tests 403/404/401 vérifient l'ABSENCE de body CSV (pas seulement le
 * statut : Content-Type sans text/csv + JSON d'erreur).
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
import { GET } from "@/app/api/weddings/[weddingId]/households/[householdId]/export/route";

import {
  resetTenancyData,
  seedTenancyFixtures,
  type TenancyFixtures,
} from "../tenancy/helpers";

const mockGetSessionUser = vi.mocked(getSessionUser);

let fx: TenancyFixtures;
let dupont: { id: string };

beforeAll(async () => {
  await resetTenancyData();
  fx = await seedTenancyFixtures();

  const created = await db.household.create({
    data: {
      weddingId: fx.weddingA.id,
      name: "Famille Dupont",
      guests: {
        create: {
          weddingId: fx.weddingA.id,
          name: "Jeanne Dupont",
          isPrimary: true,
        },
      },
    },
  });
  dupont = { id: created.id };
});

/** Appelle le route handler GET export avec des params Next typés. */
function callGET(weddingId: string, householdId: string): Promise<Response> {
  return GET(
    new Request(
      `http://localhost/api/weddings/${weddingId}/households/${householdId}/export`
    ),
    { params: Promise.resolve({ weddingId, householdId }) }
  );
}

/**
 * Body CSV en octets BRUTS + texte décodé. res.text() retire le BOM UTF-8
 * au décodage (WHATWG) : la présence du BOM se vérifie sur les octets
 * EF BB BF du body servi — comme le fera Excel au téléchargement.
 */
async function csvBody(res: Response): Promise<{ bytes: Uint8Array; text: string }> {
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const text = new TextDecoder("utf-8").decode(bytes);
  return { bytes, text };
}

describe("7.5-4b — GET export foyer (handler HTTP)", () => {
  test("1. 200 owner : Content-Disposition + Content-Type text/csv + no-store", async () => {
    mockGetSessionUser.mockResolvedValue({
      id: fx.owner.id,
      email: "olga-owner@test.local",
      name: null,
      role: "manager",
    });

    const res = await callGET(fx.weddingA.id, dupont.id);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="foyer-famille-dupont.csv"'
    );
    expect(res.headers.get("cache-control")).toBe("no-store");

    // Le body est bien un CSV (BOM EF BB BF en octets) — pas un JSON d'erreur déguisé.
    const { bytes, text } = await csvBody(res);
    expect(bytes[0]).toBe(0xef);
    expect(bytes[1]).toBe(0xbb);
    expect(bytes[2]).toBe(0xbf);
    expect(text).toContain("Nom;Email;Rôle;Âge;RSVP;Régime alimentaire");
  });

  test("2. 200 observer : la lecture autorise l'export (assertWeddingRead)", async () => {
    mockGetSessionUser.mockResolvedValue({
      id: fx.observer.id,
      email: "lise-observer@test.local",
      name: null,
      role: "manager",
    });

    const res = await callGET(fx.weddingA.id, dupont.id);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="foyer-famille-dupont.csv"'
    );

    const lines = (await res.text())
      .replace(/^\uFEFF/, "")
      .trimEnd()
      .split("\r\n");
    expect(lines).toHaveLength(2); // en-tête + Jeanne (primary d'abord)
    expect(lines[1].startsWith("Jeanne Dupont;")).toBe(true);
  });

  test("3. 403 outsider : aucun body CSV", async () => {
    mockGetSessionUser.mockResolvedValue({
      id: fx.outsider.id,
      email: "hors-tenant@test.local",
      name: null,
      role: "manager",
    });

    const res = await callGET(fx.weddingA.id, dupont.id);
    expect(res.status).toBe(403);
    expect(res.headers.get("content-type")).not.toContain("text/csv");
    expect(res.headers.get("content-disposition")).toBeNull();
    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain("Accès refusé");
  });

  test("4. 401 sans session : aucun body CSV", async () => {
    mockGetSessionUser.mockResolvedValue(null);

    const res = await callGET(fx.weddingA.id, dupont.id);
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).not.toContain("text/csv");
    expect(res.headers.get("content-disposition")).toBeNull();
    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain("Session");
  });

  test("5. 404 foyer inexistant : aucun body CSV", async () => {
    mockGetSessionUser.mockResolvedValue({
      id: fx.owner.id,
      email: "olga-owner@test.local",
      name: null,
      role: "manager",
    });

    const res = await callGET(fx.weddingA.id, "clx-inexistant-0000000000");
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).not.toContain("text/csv");
    expect(res.headers.get("content-disposition")).toBeNull();
    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain("Foyer introuvable");
  });
});
