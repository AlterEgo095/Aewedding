/**
 * ÉTAPE 3 — CAS 3/4 : Portail public — le brouillon et le suspendu n'existent
 * pas (PUBLISHED_FILTER)
 *
 * Politique : TOUTE lecture publique (/m/[slug]) exige status="published" ET
 * suspendedAt=null. Un mariage brouillon ou suspendu renvoie null → la route
 * répond 404 : aucune fuite d'existence. Le périmètre du gestionnaire reste
 * lui strictement limité à SES mariages.
 */

import { beforeAll, describe, expect, test } from "vitest";

import {
  getPublishedWeddingBySlug,
  listAccessibleWeddings,
  listAllWeddingsForAdmin,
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

describe("CAS 3 — getPublishedWeddingBySlug applique PUBLISHED_FILTER", () => {
  test("le mariage PUBLIÉ est servi avec son périmètre public", async () => {
    const wedding = await getPublishedWeddingBySlug(fx.weddingA.slug);
    expect(wedding).not.toBeNull();
    expect(wedding!.id).toBe(fx.weddingA.id);
    // Minimisation des données publiques : le nombre d'invités n'est JAMAIS
    // exposé (seulement un booléen "a des invités").
    expect(wedding!._count.guests).toBe(2);
  });

  test("le mariage BROUILLON renvoie null (404 côté route)", async () => {
    expect(await getPublishedWeddingBySlug(fx.weddingB.slug)).toBeNull();
  });

  test("le mariage PUBLIÉ puis SUSPENDU renvoie null (404 côté route)", async () => {
    expect(await getPublishedWeddingBySlug(fx.weddingC.slug)).toBeNull();
  });
});

describe("CAS 3 — périmètre des listes de mariages", () => {
  test("le gestionnaire ne voit QUE les mariages dont il est membre", async () => {
    // « outsider » est membre du mariage B (brouillon) uniquement.
    const weddings = await listAccessibleWeddings(fx.outsider.id);
    expect(weddings.map((w) => w.id)).toEqual([fx.weddingB.id]);
    // Le owner voit les mariages A et C (membre des deux).
    const owned = await listAccessibleWeddings(fx.owner.id);
    expect(owned.map((w) => w.id).sort()).toEqual(
      [fx.weddingA.id, fx.weddingC.id].sort()
    );
  });

  test("le dashboard super_admin voit tous les tenants", async () => {
    const all = await listAllWeddingsForAdmin();
    expect(all.map((w) => w.id).sort()).toEqual(
      [fx.weddingA.id, fx.weddingB.id, fx.weddingC.id].sort()
    );
  });
});
