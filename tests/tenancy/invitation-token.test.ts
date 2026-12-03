/**
 * ÉTAPE 3 — CAS 4/4 : Tokens d'invitation — anti-énumération inter-tenants
 *
 * Politiques :
 *  - `getGuestBySlugAndToken` : le token est résolu ENSEMBLE avec le slug du
 *    mariage (jointure guest↔wedding) — un token émis pour un autre mariage
 *    est inutilisable sur un tenant voisin, et le mariage doit être publié.
 *  - `findGuestInvitationBySlugAndName` : recherche limitée au tenant courant,
 *    404 si le mariage n'est pas publié, et ne renvoie QUE nom + token.
 */

import { beforeAll, describe, expect, test } from "vitest";

import {
  ApiError,
  findGuestInvitationBySlugAndName,
  getGuestBySlugAndToken,
} from "@/lib/tenancy";

import {
  resetTenancyData,
  seedTenancyFixtures,
  type TenancyFixtures,
} from "./helpers";

let fx: TenancyFixtures;

beforeAll(async () => {
  await resetTenancyData();
  fx = await seedTenancyFixtures();
});

describe("CAS 4 — getGuestBySlugAndToken anti cross-tenant", () => {
  test("le token d'un invité du mariage B est INUTILISABLE sur le mariage A", async () => {
    // Tentative d'énumération : token valide de B, slug de A.
    expect(
      await getGuestBySlugAndToken(fx.weddingA.slug, fx.guestB1.guestToken)
    ).toBeNull();
  });

  test("le token légitime du mariage A résout l'invité attendu", async () => {
    const guest = await getGuestBySlugAndToken(
      fx.weddingA.slug,
      fx.guestA1.guestToken
    );
    expect(guest).not.toBeNull();
    expect(guest!.id).toBe(fx.guestA1.id);
    expect(guest!.wedding.id).toBe(fx.weddingA.id);
  });

  test("le token du mariage B sur son PROPRE slug échoue aussi (brouillon non publié)", async () => {
    expect(
      await getGuestBySlugAndToken(fx.weddingB.slug, fx.guestB1.guestToken)
    ).toBeNull();
  });

  test("les probes triviales (token court / vide) sont jetées avant requête", async () => {
    expect(await getGuestBySlugAndToken(fx.weddingA.slug, "")).toBeNull();
    expect(await getGuestBySlugAndToken(fx.weddingA.slug, "court")).toBeNull();
  });
});

describe("CAS 4 — findGuestInvitationBySlugAndName : périmètre + confidentialité", () => {
  test("la recherche trouve Clémence sur le tenant A (insensible casse/accents)", async () => {
    const results = await findGuestInvitationBySlugAndName(
      fx.weddingA.slug,
      "  cléMENCE  dub "
    );
    expect(results).toHaveLength(1);
    expect(results[0]).toEqual({
      name: fx.guestA1.name,
      guestToken: fx.guestA1.guestToken,
    });
    // Confidentialité : AUCUNE autre donnée (email, RSVP, régime…) n'est
    // renvoyée — uniquement nom + token.
    expect(Object.keys(results[0]).sort()).toEqual(["guestToken", "name"]);
  });

  test("la recherche ne fuit AUCUN invité du tenant voisin", async () => {
    // « Helena » existe dans le mariage B — jamais retournée depuis le
    // périmètre du mariage A.
    const results = await findGuestInvitationBySlugAndName(
      fx.weddingA.slug,
      "Helena"
    );
    expect(results).toEqual([]);
  });

  test("404 sur mariage brouillon (aucune fuite d'existence)", async () => {
    await expect(
      findGuestInvitationBySlugAndName(fx.weddingB.slug, "Helena")
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 404,
      message: "Site introuvable.",
    } satisfies Partial<ApiError>);
  });

  test("404 sur mariage suspendu", async () => {
    await expect(
      findGuestInvitationBySlugAndName(fx.weddingC.slug, "Clémence")
    ).rejects.toMatchObject({ status: 404 });
  });
});
