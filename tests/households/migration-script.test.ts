/**
 * PHASE 7.5 ÉTAPE 2 — Migration des invités vers les foyers (Household)
 *
 * Suite Vitest couvrant la logique de src/lib/household-migration.ts :
 *   · heuristique de regroupement par dernier mot du nom (familles) ;
 *   · invité seul → foyer nommé avec son NOM COMPLET ;
 *   · isPrimary = premier invité chronologique (invariant exactement un) ;
 *   · idempotence : relance sans duplication + rattachement aux foyers
 *     existants pour les nouveaux orphelins ;
 *   · dry-run : rapport calculé, base INCHANGÉE ;
 *   · isolation : le regroupement ne traverse jamais les tenants.
 *
 * Comme les suites tenancy/tables, on teste la LOGIQUE MÉTIER via le client
 * Prisma `@/lib/db` (base SQLite dédiée des tests — cf. vitest.config.ts),
 * pas des route handlers HTTP.
 */

import { beforeAll, describe, expect, test } from "vitest";

import { db } from "@/lib/db";
import {
  computeMigrationPlan,
  migrateGuestsToHouseholds,
  normalizeToken,
} from "@/lib/household-migration";

import {
  resetTenancyData,
  seedTenancyFixtures,
  type TenancyFixtures,
} from "../tenancy/helpers";

/* ─────────────────────────────────────────────────────────────────────────────
 * Fixtures locales
 * ───────────────────────────────────────────────────────────────────────────── */

let fx: TenancyFixtures;

/** Horodatages fixes → ordre chronologique DÉTERMINISTE des invités. */
const T = (n: number) => new Date(Date.UTC(2025, 5, 10, 12, n, 0));

async function createGuestFixture(
  weddingId: string,
  name: string,
  createdAt: Date,
  extra?: { isChild?: boolean; age?: number }
) {
  return db.guest.create({
    data: { weddingId, name, createdAt, ...extra },
  });
}

beforeAll(async () => {
  await resetTenancyData();
  fx = await seedTenancyFixtures();
});

describe("Phase 7.5 — migration des invités vers les foyers", () => {
  test("3 Dupont + 1 Martin → 1 foyer Dupont (3 membres, Jean primary) + 1 foyer au nom complet", async () => {
    // Scénario de la spécification : 3 invités "Dupont" + 1 invité "Martin".
    const wedding = await db.wedding.create({
      data: {
        name: "Sophie & Marc",
        slug: `households-mig-${Date.now()}`,
        ownerId: fx.planner.id,
        status: "draft",
        members: { create: [{ userId: fx.planner.id, role: "planner" }] },
      },
    });

    const jean = await createGuestFixture(wedding.id, "Jean Dupont", T(1));
    const marie = await createGuestFixture(wedding.id, "Marie Dupont", T(2));
    const leo = await createGuestFixture(wedding.id, "Léo Dupont", T(3), {
      isChild: true,
      age: 6,
    });
    await createGuestFixture(wedding.id, "Paul Martin", T(4));

    const report = await migrateGuestsToHouseholds(db, {
      weddingId: wedding.id,
    });

    expect(report.dryRun).toBe(false);
    expect(report.weddings).toHaveLength(1);
    expect(report.weddings[0].orphanCount).toBe(4);
    expect(report.weddings[0].createdHouseholds).toBe(2);
    expect(report.weddings[0].assignedGuests).toBe(4);
    expect(report.totals.createdHouseholds).toBe(2);

    const households = await db.household.findMany({
      where: { weddingId: wedding.id },
      include: { guests: { orderBy: { createdAt: "asc" } } },
    });
    expect(households).toHaveLength(2);

    const dupont = households.find((h) => h.name === "Dupont");
    const martin = households.find((h) => h.name === "Paul Martin");
    expect(dupont).toBeDefined();
    expect(martin).toBeDefined();

    // Foyer "Dupont" : 3 membres, Jean (premier chronologique) principal.
    expect(dupont!.guests.map((g) => g.name).sort()).toEqual(
      ["Jean Dupont", "Léo Dupont", "Marie Dupont"]
    );
    expect(dupont!.guests.find((g) => g.id === jean.id)!.isPrimary).toBe(true);
    expect(dupont!.guests.find((g) => g.id === marie.id)!.isPrimary).toBe(false);
    expect(dupont!.guests.find((g) => g.id === leo.id)!.isPrimary).toBe(false);
    // Champs enfants préservés par la migration (aucune autre écriture).
    expect(dupont!.guests.find((g) => g.id === leo.id)!.isChild).toBe(true);
    expect(dupont!.guests.find((g) => g.id === leo.id)!.age).toBe(6);

    // Invité seul → foyer de 1 personne nommé avec son NOM COMPLET.
    expect(martin!.guests).toHaveLength(1);
    expect(martin!.guests[0].name).toBe("Paul Martin");
    expect(martin!.guests[0].isPrimary).toBe(true);

    // Cleanup local (les autres suites repartent d'une base resetée).
    await db.wedding.delete({ where: { id: wedding.id } });
  });

  test("idempotent : relance sans duplication + nouveaux orphelins rattachés au foyer existant", async () => {
    const wedding = await db.wedding.create({
      data: {
        name: "Nadia & Tom",
        slug: `households-idem-${Date.now()}`,
        ownerId: fx.planner.id,
        status: "draft",
        members: { create: [{ userId: fx.planner.id, role: "planner" }] },
      },
    });

    await createGuestFixture(wedding.id, "Anna Rossi", T(1));
    await createGuestFixture(wedding.id, "Marco Rossi", T(2));

    const first = await migrateGuestsToHouseholds(db, { weddingId: wedding.id });
    expect(first.totals.createdHouseholds).toBe(1);

    // Relance immédiate : plus aucun orphelin → rien ne bouge.
    const rerun = await migrateGuestsToHouseholds(db, { weddingId: wedding.id });
    expect(rerun.totals.createdHouseholds).toBe(0);
    expect(rerun.totals.assignedGuests).toBe(0);
    expect(await db.household.count({ where: { weddingId: wedding.id } })).toBe(1);

    // Nouvel orphelin homonyme → rattaché au foyer existant (pas de duplicata).
    await createGuestFixture(wedding.id, "Claire Rossi", T(3));
    const third = await migrateGuestsToHouseholds(db, { weddingId: wedding.id });
    expect(third.totals.createdHouseholds).toBe(0);
    expect(third.totals.assignedGuests).toBe(1);
    expect(third.weddings[0].groups[0].matchedExisting).toBe(true);

    const household = await db.household.findFirstOrThrow({
      where: { weddingId: wedding.id },
      include: { guests: true },
    });
    expect(household.guests).toHaveLength(3);
    // L'invariant "exactement un principal" survit à l'ajout : Anna reste primary.
    const primaries = household.guests.filter((g) => g.isPrimary);
    expect(primaries).toHaveLength(1);
    expect(primaries[0].name).toBe("Anna Rossi");

    await db.wedding.delete({ where: { id: wedding.id } });
  });

  test("dry-run : le rapport est calculé mais la base reste inchangée", async () => {
    const wedding = await db.wedding.create({
      data: {
        name: "Lina & Sam",
        slug: `households-dry-${Date.now()}`,
        ownerId: fx.planner.id,
        status: "draft",
        members: { create: [{ userId: fx.planner.id, role: "planner" }] },
      },
    });

    await createGuestFixture(wedding.id, "Eva Bernard", T(1));
    await createGuestFixture(wedding.id, "Hugo Bernard", T(2));

    const report = await migrateGuestsToHouseholds(db, {
      dryRun: true,
      weddingId: wedding.id,
    });

    // Le plan est complet et correct…
    expect(report.dryRun).toBe(true);
    expect(report.weddings[0].groups).toHaveLength(1);
    expect(report.weddings[0].groups[0].householdName).toBe("Bernard");
    expect(report.weddings[0].groups[0].guestNames.sort()).toEqual([
      "Eva Bernard",
      "Hugo Bernard",
    ]);
    expect(report.weddings[0].groups[0].primaryName).toBe("Eva Bernard");
    // …mais le foyer serait créé : aucun id en dry-run.
    expect(report.weddings[0].groups[0].householdId).toBeNull();

    // La base est INCHANGÉE : ni foyer, ni householdId sur les invités.
    expect(await db.household.count({ where: { weddingId: wedding.id } })).toBe(0);
    const guests = await db.guest.findMany({ where: { weddingId: wedding.id } });
    expect(guests.every((g) => g.householdId === null)).toBe(true);
    expect(guests.every((g) => g.isPrimary === false)).toBe(true);

    await db.wedding.delete({ where: { id: wedding.id } });
  });

  test("isolation : deux homonymes de tenants différents ne fusionnent jamais", async () => {
    const [w1, w2] = await Promise.all([
      db.wedding.create({
        data: {
          name: "Tenant 1",
          slug: `households-t1-${Date.now()}`,
          ownerId: fx.planner.id,
          status: "draft",
          members: { create: [{ userId: fx.planner.id, role: "planner" }] },
        },
      }),
      db.wedding.create({
        data: {
          name: "Tenant 2",
          slug: `households-t2-${Date.now()}`,
          ownerId: fx.outsider.id,
          status: "draft",
          members: { create: [{ userId: fx.outsider.id, role: "owner" }] },
        },
      }),
    ]);

    await createGuestFixture(w1.id, "Rosa Camara", T(1));
    await createGuestFixture(w2.id, "Fatou Camara", T(1));

    await migrateGuestsToHouseholds(db);

    // Invités seuls → foyers à leur NOM COMPLET, un par tenant — jamais un
    // foyer partagé entre mariages (même clé de famille "camara").
    const h1 = await db.household.findMany({
      where: { weddingId: w1.id, name: "Rosa Camara" },
      include: { guests: true },
    });
    const h2 = await db.household.findMany({
      where: { weddingId: w2.id, name: "Fatou Camara" },
      include: { guests: true },
    });
    expect(h1).toHaveLength(1);
    expect(h2).toHaveLength(1);
    expect(h1[0].guests.map((g) => g.name)).toEqual(["Rosa Camara"]);
    expect(h2[0].guests.map((g) => g.name)).toEqual(["Fatou Camara"]);
    expect(h1[0].id).not.toBe(h2[0].id);
    // Aucun foyer de w1 ne contient d'invité de w2 (isolation stricte).
    const allW1 = await db.household.findMany({
      where: { weddingId: w1.id },
      include: { guests: { select: { weddingId: true } } },
    });
    expect(
      allW1.every((h) => h.guests.every((g) => g.weddingId === w1.id))
    ).toBe(true);

    await Promise.all([
      db.wedding.delete({ where: { id: w1.id } }),
      db.wedding.delete({ where: { id: w2.id } }),
    ]);
  });

  test("pure function : normalisation des accents / casse dans la clé de famille", () => {
    expect(normalizeToken("Dupont")).toBe("dupont");
    expect(normalizeToken("DÜPÔNT")).toBe("dupont");

    const plan = computeMigrationPlan([
      { id: "g1", name: "Jean DUPONT", createdAt: T(1) },
      { id: "g2", name: "marie dupont", createdAt: T(2) },
      { id: "g3", name: "Léa Duponté", createdAt: T(3) },
    ]);
    // "duponté" ≠ "dupont" (clé distincte) : 2 groupes, ordre chronologique.
    expect(plan).toHaveLength(2);
    expect(plan[0].familyKey).toBe("dupont");
    expect(plan[0].householdName).toBe("DUPONT");
    expect(plan[0].guests.map((g) => g.id)).toEqual(["g1", "g2"]);
    expect(plan[1].familyKey).toBe("duponte");
    // Invité seul → nom complet.
    expect(plan[1].householdName).toBe("Léa Duponté");
  });
});
