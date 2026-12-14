/**
 * ÉTAPE 7.5-5 (L2) — reconcileHouseholdTables (action lib, SANS mock)
 *
 * Discipline Phase 7.5 : les actions lib sont appelées DIRECTEMENT avec des
 * userId de fixtures — assertWeddingWrite / Prisma restent le code de prod
 * (aucun mock de session, aucune mock de garde).
 *
 * Couverture (6 tests) :
 *  1. Nominal : 3 foyers dispersés (formes variées) → 1 appel → 3 réunifiés,
 *     chaque membre à la table cible (assert base).
 *  2. Primary SANS table → table la plus fréquente ; égalité → plus petit
 *     numéro (règle déterministe A5).
 *  3. Cas COHÉRENT isolé (A1) : foyer tous à table 1 + foyer vide + orphelins
 *     → `reconciledHouseholds = 0`, base inchangée.
 *  4. Idempotence : 2ᵉ appel consécutif → 0.
 *  5. Tenancy 403 : observer ET manager hors-tenant (garde RÉEL) — base
 *     inchangée (aucune écriture partielle).
 *  6. Table cible manquante → foyer INTACT (pas de fallback vers une autre
 *     table : le primary manquant bloque, on ne recrée pas l'état « table
 *     inexistante »).
 */

import { beforeAll, describe, expect, test } from "vitest";

import { db } from "@/lib/db";
import { ApiError } from "@/lib/tenancy";
import { reconcileHouseholdTables } from "@/lib/households";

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

/** Crée les tables 1..N du mariage A (capacité 8). */
async function seedTables(count: number) {
  for (let n = 1; n <= count; n++) {
    await db.weddingTable.create({
      data: { weddingId: fx.weddingA.id, number: n, capacity: 8, sortOrder: n },
    });
  }
}

type MemberSeed = { name: string; tableNumber: number | null; isPrimary?: boolean };

/** Crée un foyer du mariage A avec des membres déjà placés (décor Phase 7). */
async function seedHousehold(name: string, members: MemberSeed[]) {
  const created = await db.household.create({
    data: {
      weddingId: fx.weddingA.id,
      name,
      guests: {
        create: members.map((m) => ({
          weddingId: fx.weddingA.id,
          name: m.name,
          isPrimary: m.isPrimary ?? false,
          tableNumber: m.tableNumber,
        })),
      },
    },
    include: { guests: true },
  });
  return created;
}

/** Lit les tableNumber des membres d'un foyer, ordre création (base = vérité). */
async function memberTables(householdId: string): Promise<(number | null)[]> {
  const members = await db.guest.findMany({
    where: { householdId, weddingId: fx.weddingA.id },
    select: { tableNumber: true },
    orderBy: { createdAt: "asc" },
  });
  return members.map((m) => m.tableNumber);
}

describe("7.5-5 — reconcileHouseholdTables (lib, sans mock)", () => {
  test("1. Nominal : 3 foyers dispersés → 3 réunifiés, membres à la table du primary", async () => {
    await seedTables(6);

    const dupont = await seedHousehold("Famille Dupont", [
      { name: "Jean Dupont", tableNumber: 1, isPrimary: true },
      { name: "Marie Dupont", tableNumber: 3 },
    ]);
    const martin = await seedHousehold("Famille Martin", [
      { name: "Paul Martin", tableNumber: 2, isPrimary: true },
      { name: "Paulette Martin", tableNumber: 2 },
      { name: "Léo Martin", tableNumber: 5 },
      { name: "Zoé Martin", tableNumber: null },
    ]);
    const sansTable = await seedHousehold("Famille Primaire", [
      { name: "Anna Primaire", tableNumber: null, isPrimary: true },
      { name: "Bob Primaire", tableNumber: 4 },
      { name: "Carl Primaire", tableNumber: 4 },
      { name: "Dan Primaire", tableNumber: 6 },
    ]);

    const result = await reconcileHouseholdTables(fx.owner.id, fx.weddingA.id);
    expect(result.reconciledHouseholds).toBe(3);

    // A5 : le PRIMARY gagne — Dupont @1 (même si 3 existait), Martin @2.
    expect(await memberTables(dupont.id)).toEqual([1, 1]);
    expect(await memberTables(martin.id)).toEqual([2, 2, 2, 2]);
    // Primary sans table → table la PLUS FRÉQUENTE (4 : deux membres).
    expect(await memberTables(sansTable.id)).toEqual([4, 4, 4, 4]);
  });

  test("2. Primary sans table : plus fréquente ; ÉGALITÉ → plus petit numéro (A5)", async () => {
    // Tables 1..6 existent (test 1). Foyers à primary sans table :
    const frequent = await seedHousehold("Famille Fréquence", [
      { name: "F Un", tableNumber: null, isPrimary: true },
      { name: "F Deux", tableNumber: 1 },
      { name: "F Trois", tableNumber: 1 },
      { name: "F Quatre", tableNumber: 2 },
    ]);
    // Égalité 2↔3 (deux membres chacun) → PLUS PETIT numéro = 2.
    const tie = await seedHousehold("Famille Égalité", [
      { name: "E Un", tableNumber: null, isPrimary: true },
      { name: "E Deux", tableNumber: 2 },
      { name: "E Trois", tableNumber: 2 },
      { name: "E Quatre", tableNumber: 3 },
      { name: "E Cinq", tableNumber: 3 },
    ]);

    const result = await reconcileHouseholdTables(fx.owner.id, fx.weddingA.id);
    expect(result.reconciledHouseholds).toBe(2);

    expect(await memberTables(frequent.id)).toEqual([1, 1, 1, 1]);
    expect(await memberTables(tie.id)).toEqual([2, 2, 2, 2, 2]);
  });

  test("3. Cas cohérent isolé (A1) : foyer tous@1 + foyer vide + orphelins → 0, base inchangée", async () => {
    // Décor : un foyer COHÉRENT (tous à table 1), un foyer VIDE, et un
    // orphelin placé — RIEN n'est dispersé → aucun foyer réunifié.
    const coherent = await seedHousehold("Famille Cohérente", [
      { name: "C Un", tableNumber: 1, isPrimary: true },
      { name: "C Deux", tableNumber: 1 },
    ]);
    const empty = await db.household.create({
      data: { weddingId: fx.weddingA.id, name: "Foyer Vide Reconcile" },
    });
    await db.guest.update({
      where: { id: fx.guestA1.id },
      data: { tableNumber: 1 },
    });

    const result = await reconcileHouseholdTables(fx.owner.id, fx.weddingA.id);

    // A1 — assertion ISOLÉE : un foyer cohérent n'est JAMAIS compté.
    expect(result.reconciledHouseholds).toBe(0);

    // Base inchangée : cohérent reste @1, orphelin reste @1, foyer vide intact.
    expect(await memberTables(coherent.id)).toEqual([1, 1]);
    const orphan = await db.guest.findUnique({
      where: { id: fx.guestA1.id },
      select: { tableNumber: true },
    });
    expect(orphan?.tableNumber).toBe(1);
    const stillThere = await db.household.findUnique({
      where: { id: empty.id },
      select: { id: true },
    });
    expect(stillThere?.id).toBe(empty.id);
  });

  test("4. Idempotence : 2ᵉ appel consécutif → 0 (base déjà réunifiée)", async () => {
    const result = await reconcileHouseholdTables(fx.owner.id, fx.weddingA.id);
    expect(result.reconciledHouseholds).toBe(0);

    // Spot-check : le foyer cohérent du test 3 n'a pas bougé.
    const coherent = await db.household.findFirst({
      where: { weddingId: fx.weddingA.id, name: "Famille Cohérente" },
      select: { id: true },
    });
    expect(coherent).not.toBeNull();
    expect(await memberTables(coherent!.id)).toEqual([1, 1]);
  });

  test("5. Tenancy 403 : observer ET hors-tenant (garde RÉEL), foyer intact", async () => {
    const dispersed = await seedHousehold("Famille Tenancy", [
      { name: "T Un", tableNumber: 2, isPrimary: true },
      { name: "T Deux", tableNumber: 3 },
    ]);

    // Observer : accès lecture seule — l'écriture est refusée AVANT toute
    // lecture/écriture (assertWeddingWrite première ligne).
    await expect(
      reconcileHouseholdTables(fx.observer.id, fx.weddingA.id)
    ).rejects.toMatchObject({ status: 403 });

    // Manager hors-tenant (owner du mariage B) : 403 également.
    await expect(
      reconcileHouseholdTables(fx.outsider.id, fx.weddingA.id)
    ).rejects.toMatchObject({ status: 403 });

    // Aucune écriture partielle : le foyer reste dispersé {2, 3}.
    expect(await memberTables(dispersed.id)).toEqual([2, 3]);
  });

  test("6. Table cible manquante → foyer INTACT (pas de fallback)", async () => {
    // Nettoyage : le foyer du test 5 (laissé dispersé volontairement) est
    // réunifié par un appel owner — le décor repart de zéro.
    const cleanup = await reconcileHouseholdTables(fx.owner.id, fx.weddingA.id);
    expect(cleanup.reconciledHouseholds).toBeGreaterThanOrEqual(1);

    // Foyer dont le PRIMARY pointe vers la table 7 qui N'EXISTE PAS
    // (tables 1..6 seulement) : héritage Phase 7 « invités sur table
    // supprimée ». Le primary est la référence (A5) — pas de fallback vers
    // la table 1 du second membre : le foyer reste INTACT.
    const missing = await seedHousehold("Famille TableFantôme", [
      { name: "G Un", tableNumber: 7, isPrimary: true },
      { name: "G Deux", tableNumber: 1 },
    ]);

    const result = await reconcileHouseholdTables(fx.owner.id, fx.weddingA.id);
    expect(result.reconciledHouseholds).toBe(0);
    expect(await memberTables(missing.id)).toEqual([7, 1]);
  });
});
