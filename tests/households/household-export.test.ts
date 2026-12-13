// ⚠️ Ce fichier mocke @/lib/auth (getSessionUser) uniquement. Les gardes
// tenancy (assertWeddingRead) sont RÉELLES (discipline D5 : jamais mockées).

/**
 * ÉTAPE 7.5-4b — Export CSV d'UN foyer
 * (GET /api/weddings/weddingId/households/householdId/export)
 *
 * Couverture CONTENU (8 tests) :
 *  1. Nominal : foyer 3 membres (1 primary, 1 adulte, 1 enfant) → CSV
 *     contient en-tête + 3 lignes, BOM UTF-8 présent, `;` présent, ordre
 *     primary-first puis alphabétique.
 *  2. Lien d'invitation : chaque ligne contient /m/{slug}/invitation/{token}
 *     avec le BON token par invité (base = resolvePublicBaseUrl).
 *  3. Rôle : Principal sur le primary, Enfant · 8 ans sur l'enfant, Membre
 *     sur l'adulte (+ colonne Âge et régime alimentaire).
 *  4. Foyer vide : 0 invité → CSV avec en-tête seulement (pas de throw).
 *  5. 404 uniforme : foyer inexistant → 404, aucun body CSV.
 *  6. 404 cross-tenant : manager A sur foyer de B → 404 uniforme, aucune
 *     donnée leakée (ni CSV, ni noms de membres B).
 *  7. 403 : outsider (aucun accès au mariage) → 403, aucun body CSV.
 *  8. 401 : sans session → 401, aucun body CSV.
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
import { resolvePublicBaseUrl } from "@/lib/email";
import { GET } from "@/app/api/weddings/[weddingId]/households/[householdId]/export/route";

import {
  resetTenancyData,
  seedTenancyFixtures,
  type TenancyFixtures,
} from "../tenancy/helpers";

const mockGetSessionUser = vi.mocked(getSessionUser);

let fx: TenancyFixtures;
let dupont: {
  id: string;
  guests: { name: string; guestToken: string }[];
};
let vide: { id: string };
let crossB: { id: string };

const HEADER = "Nom;Email;Rôle;Âge;RSVP;Régime alimentaire;Lien d'invitation";

/** Découpe un body CSV en lignes (BOM retiré, CRLF, CRLF final tronqué). */
function csvLines(text: string): string[] {
  return text.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
}

/**
 * Body CSV en octets BRUTS + texte décodé. res.text() retire le BOM UTF-8
 * au décodage (WHATWG « UTF-8 decode ») : la présence du BOM se vérifie sur
 * les octets EF BB BF du body servi, pas sur le texte décodé.
 */
async function csvBody(res: Response): Promise<{ bytes: Uint8Array; text: string }> {
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const text = new TextDecoder("utf-8").decode(bytes);
  return { bytes, text };
}

let jeanneToken = "";
let leaToken = "";
let marcToken = "";

beforeAll(async () => {
  await resetTenancyData();
  fx = await seedTenancyFixtures();

  // Foyer nominal du mariage A : 1 primary, 1 adulte, 1 enfant de 8 ans.
  const created = await db.household.create({
    data: {
      weddingId: fx.weddingA.id,
      name: "Famille Dupont",
      email: "jeanne@dupont.test",
      guests: {
        create: [
          {
            weddingId: fx.weddingA.id,
            name: "Jeanne Dupont",
            email: "jeanne@dupont.test",
            rsvpStatus: "confirmed",
            isPrimary: true,
          },
          {
            weddingId: fx.weddingA.id,
            name: "Marc Dupont",
            rsvpStatus: "pending",
            dietaryReqs: "Végétarien",
          },
          {
            weddingId: fx.weddingA.id,
            name: "Léa Dupont",
            rsvpStatus: "declined",
            isChild: true,
            age: 8,
          },
        ],
      },
    },
    include: { guests: true },
  });
  dupont = {
    id: created.id,
    guests: created.guests.map((g) => ({ name: g.name, guestToken: g.guestToken })),
  };
  jeanneToken = dupont.guests.find((g) => g.name === "Jeanne Dupont")!.guestToken;
  leaToken = dupont.guests.find((g) => g.name === "Léa Dupont")!.guestToken;
  marcToken = dupont.guests.find((g) => g.name === "Marc Dupont")!.guestToken;

  // Foyer vide du mariage A.
  vide = await db.household.create({
    data: { weddingId: fx.weddingA.id, name: "Foyer Vide Export" },
  });

  // Foyer du mariage B (cross-tenant — jamais visible depuis A).
  const createdB = await db.household.create({
    data: {
      weddingId: fx.weddingB.id,
      name: "Famille CrossB",
      guests: {
        create: { weddingId: fx.weddingB.id, name: "Helena CrossB" },
      },
    },
  });
  crossB = { id: createdB.id };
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

function asOwner(): void {
  mockGetSessionUser.mockResolvedValue({
    id: fx.owner.id,
    email: "olga-owner@test.local",
    name: null,
    role: "manager",
  });
}

describe("7.5-4b — export CSV d'un foyer (contenu)", () => {
  test("1. Nominal : BOM + `;` + en-tête + 3 lignes, primary-first puis alphabétique", async () => {
    asOwner();
    const res = await callGET(fx.weddingA.id, dupont.id);
    expect(res.status).toBe(200);

    const { bytes, text } = await csvBody(res);
    // BOM UTF-8 EN OCTETS (EF BB BF) en tête — Excel FR.
    expect(bytes[0]).toBe(0xef);
    expect(bytes[1]).toBe(0xbb);
    expect(bytes[2]).toBe(0xbf);
    // Séparateur `;` présent.
    expect(text.includes(";")).toBe(true);

    const lines = csvLines(text);
    expect(lines).toHaveLength(4); // en-tête + 3 invités
    expect(lines[0]).toBe(HEADER);

    // Ordre : primary-first (Jeanne), puis alphabétique (Léa < Marc).
    const names = lines.slice(1).map((l) => l.split(";")[0]);
    expect(names).toEqual(["Jeanne Dupont", "Léa Dupont", "Marc Dupont"]);
  });

  test("2. Lien d'invitation : /m/{slug}/invitation/{token} — le BON token par invité", async () => {
    asOwner();
    const res = await callGET(fx.weddingA.id, dupont.id);
    expect(res.status).toBe(200);

    const lines = csvLines(await res.text());
    const base = resolvePublicBaseUrl("http://localhost");
    const tokensByName = new Map([
      ["Jeanne Dupont", jeanneToken],
      ["Marc Dupont", marcToken],
      ["Léa Dupont", leaToken],
    ]);

    for (const line of lines.slice(1)) {
      const cells = line.split(";");
      const token = tokensByName.get(cells[0]);
      expect(token).toBeDefined();
      // Lien tokenisé COMPLET : base (APP_URL sinon origine) + portail + token.
      expect(cells[6]).toBe(`${base}/m/${fx.weddingA.slug}/invitation/${token}`);
      expect(cells[6]).toContain(`/m/${fx.weddingA.slug}/invitation/`);
    }
  });

  test("3. Rôles : Principal / Enfant · 8 ans / Membre + Âge + régime", async () => {
    asOwner();
    const res = await callGET(fx.weddingA.id, dupont.id);
    expect(res.status).toBe(200);

    const rows = csvLines(await res.text()).slice(1).map((l) => l.split(";"));
    const jeanne = rows.find((r) => r[0] === "Jeanne Dupont");
    const lea = rows.find((r) => r[0] === "Léa Dupont");
    const marc = rows.find((r) => r[0] === "Marc Dupont");

    expect(jeanne![2]).toBe("Principal");
    expect(jeanne![3]).toBe(""); // âge non renseigné

    expect(lea![2]).toBe("Enfant · 8 ans");
    expect(lea![3]).toBe("8");

    expect(marc![2]).toBe("Membre");
    expect(marc![3]).toBe("");
    expect(marc![5]).toBe("Végétarien");

    // RSVP libellés français cohérents avec l'export global Phase 7.
    expect(jeanne![4]).toBe("Confirmé");
    expect(lea![4]).toBe("Décliné");
    expect(marc![4]).toBe("En attente");
  });

  test("4. Foyer vide : 0 invité → CSV en-tête seulement (pas de throw)", async () => {
    asOwner();
    const res = await callGET(fx.weddingA.id, vide.id);
    expect(res.status).toBe(200);

    const { bytes, text } = await csvBody(res);
    // BOM UTF-8 en octets (EF BB BF) — même pour un foyer vide.
    expect(bytes[0]).toBe(0xef);
    expect(bytes[1]).toBe(0xbb);
    expect(bytes[2]).toBe(0xbf);
    const lines = csvLines(text);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toBe(HEADER);
  });

  test("5. 404 uniforme : foyer inexistant → 404, aucun body CSV", async () => {
    asOwner();
    const res = await callGET(fx.weddingA.id, "clx-inexistant-0000000000");
    expect(res.status).toBe(404);

    // Pas de body CSV : JSON d'erreur uniquement.
    expect(res.headers.get("content-type")).not.toContain("text/csv");
    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain("Foyer introuvable");
  });

  test("6. 404 cross-tenant : owner A sur foyer de B → 404 uniforme, zéro leak", async () => {
    asOwner();
    const res = await callGET(fx.weddingA.id, crossB.id);
    expect(res.status).toBe(404);

    // 404 UNIFORME — même message qu'un foyer inexistant (pas d'énumération).
    expect(res.headers.get("content-type")).not.toContain("text/csv");
    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain("Foyer introuvable");

    // Aucune donnée du foyer B leakée dans la réponse.
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("Helena");
    expect(serialized).not.toContain("CrossB");
  });

  test("7. 403 : outsider (aucun accès au mariage) → 403, aucun body CSV", async () => {
    mockGetSessionUser.mockResolvedValue({
      id: fx.outsider.id,
      email: "hors-tenant@test.local",
      name: null,
      role: "manager",
    });

    const res = await callGET(fx.weddingA.id, dupont.id);
    expect(res.status).toBe(403);

    expect(res.headers.get("content-type")).not.toContain("text/csv");
    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain("Accès refusé");
  });

  test("8. 401 : sans session → 401, aucun body CSV", async () => {
    mockGetSessionUser.mockResolvedValue(null);

    const res = await callGET(fx.weddingA.id, dupont.id);
    expect(res.status).toBe(401);

    expect(res.headers.get("content-type")).not.toContain("text/csv");
    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain("Session");
  });
});
