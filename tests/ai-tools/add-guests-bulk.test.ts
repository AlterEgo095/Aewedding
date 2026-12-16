/**
 * ÉTAPE 7.5-6 — addGuestsBulk : format enrichi FOYERS (rétrocompat plat)
 *
 * Comme les suites households : LOGIQUE MÉTIER testée directement via
 * executeAiTool (parsing Zod + Server Actions @/lib/households + gardes
 * tenancy + client Prisma) — AUCUN appel LLM (D-E), aucun mock de session.
 *
 * Couverture (7 tests) :
 *  1. Format PLAT (rétrocompat Phase 6) : 2 orphelins, aucun foyer.
 *  2. Format FOYER : 1 foyer + 3 membres (Jean principal, Léo enfant 8 ans).
 *  3. Format MIXTE : 1 foyer + 1 orphelin dans le MÊME appel.
 *  4. Payload invalide (ni name, ni householdName) → ok:false (Zod).
 *  5. Cross-tenant : outsider (aucun accès) → 403 catchée → ok:false,
 *     aucune écriture.
 *  6. MERGE (D-A2) : householdName matchant un foyer existant (trim +
 *     insensible casse) → membres ajoutés au foyer EXISTANT, pas de doublon.
 *  7. AMBIGUÏTÉ (A1) : 2 foyers homonymes → report « Plusieurs foyers
 *     correspondent » avec les 2 IDs.
 */

import { beforeAll, describe, expect, test } from "vitest";

import { db } from "@/lib/db";
import { executeAiTool, type AiToolContext } from "@/lib/ai-tools";
import { loadWeddingSnapshot } from "@/lib/api-helpers";
import { createHouseholdWithGuests } from "@/lib/households";

import {
  resetTenancyData,
  seedTenancyFixtures,
  type TenancyFixtures,
} from "../tenancy/helpers";

let fx: TenancyFixtures;
let ctx: AiToolContext;
let outsiderCtx: AiToolContext;

beforeAll(async () => {
  await resetTenancyData();
  fx = await seedTenancyFixtures();

  const before = await loadWeddingSnapshot(fx.weddingA.id);
  if (!before) throw new Error("Snapshot weddingA manquant");
  ctx = { weddingId: fx.weddingA.id, userId: fx.owner.id, before, origin: null };

  outsiderCtx = {
    weddingId: fx.weddingA.id,
    userId: fx.outsider.id,
    before,
    origin: null,
  };
});

describe("7.5-6 — addGuestsBulk (formats enrichis)", () => {
  test("1. Format plat (rétrocompat) : 2 orphelins créés, aucun foyer", async () => {
    const result = await executeAiTool(
      "addGuestsBulk",
      {
        guests: [
          { name: "Clara Visser", email: "clara@ex.fr" },
          { name: "Paul Lambert" },
        ],
      },
      ctx
    );

    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({
      orphans: 2,
      createdHouseholds: 0,
      mergedIntoExisting: 0,
      createdGuests: 2,
    });
    expect(result.report).toContain("2 invité(s) individuel(s)");

    // Les fixtures tenancy (guestA1/guestA2) sont déjà des orphelins — on
    // vérifie que NOS 2 invités du format plat sont bien orphelins aussi.
    const orphans = await db.guest.findMany({
      where: {
        weddingId: fx.weddingA.id,
        householdId: null,
        name: { in: ["Clara Visser", "Paul Lambert"] },
      },
    });
    expect(orphans).toHaveLength(2);
    expect(orphans.every((g) => g.householdId === null)).toBe(true);
  });

  test("2. Format foyer : 1 foyer + 3 membres (Jean principal, Léo enfant 8 ans)", async () => {
    const result = await executeAiTool(
      "addGuestsBulk",
      {
        guests: [
          {
            householdName: "Famille Dupont",
            members: [
              { name: "Jean Dupont", email: "jean@ex.fr" },
              { name: "Marie Dupont" },
              { name: "Léo Dupont", isChild: true, age: 8 },
            ],
          },
        ],
      },
      ctx
    );

    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({ createdHouseholds: 1, createdGuests: 3 });

    const household = await db.household.findFirst({
      where: { weddingId: fx.weddingA.id, name: "Famille Dupont" },
      include: { guests: true },
    });
    expect(household).not.toBeNull();
    expect(household!.guests).toHaveLength(3);

    const jean = household!.guests.find((g) => g.name === "Jean Dupont");
    expect(jean?.isPrimary).toBe(true);
    expect(jean?.email).toBe("jean@ex.fr");
    const leo = household!.guests.find((g) => g.name === "Léo Dupont");
    expect(leo?.isChild).toBe(true);
    expect(leo?.age).toBe(8);
    const marie = household!.guests.find((g) => g.name === "Marie Dupont");
    expect(marie?.isPrimary).toBe(false);
  });

  test("3. Format mixte : 1 foyer + 1 orphelin dans le même appel", async () => {
    const result = await executeAiTool(
      "addGuestsBulk",
      {
        guests: [
          { householdName: "Famille Rossi", members: [{ name: "Anna Rossi" }] },
          { name: "Solo Karim" },
        ],
      },
      ctx
    );

    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({
      createdHouseholds: 1,
      orphans: 1,
      createdGuests: 2,
    });
    const rossi = await db.household.findFirst({
      where: { weddingId: fx.weddingA.id, name: "Famille Rossi" },
      include: { guests: true },
    });
    expect(rossi?.guests).toHaveLength(1);
    const karim = await db.guest.findFirst({
      where: { weddingId: fx.weddingA.id, name: "Solo Karim" },
    });
    expect(karim?.householdId).toBeNull();
  });

  test("4. Payload invalide (ni name, ni householdName) → rapport Zod, aucune écriture", async () => {
    const guestsBefore = await db.guest.count({ where: { weddingId: fx.weddingA.id } });

    const result = await executeAiTool(
      "addGuestsBulk",
      { guests: [{ foo: "bar" }] },
      ctx
    );

    expect(result.ok).toBe(false);
    expect(result.report).toContain("Arguments invalides pour addGuestsBulk");
    expect(result.report).toContain("householdName");

    const guestsAfter = await db.guest.count({ where: { weddingId: fx.weddingA.id } });
    expect(guestsAfter).toBe(guestsBefore);
  });

  test("5. Cross-tenant : outsider sans accès → 403 catchée, aucune écriture", async () => {
    const householdsBefore = await db.household.count({ where: { weddingId: fx.weddingA.id } });

    const result = await executeAiTool(
      "addGuestsBulk",
      {
        guests: [
          { householdName: "Famille Intruse", members: [{ name: "Agent Intrus" }] },
        ],
      },
      outsiderCtx
    );

    expect(result.ok).toBe(false);
    // Le garde assertWeddingWrite (via createHouseholdWithGuests) a répondu
    // 403 — converti en rapport lisible, jamais remonté au flux SSE.
    expect(result.report.length).toBeGreaterThan(0);

    const householdsAfter = await db.household.count({ where: { weddingId: fx.weddingA.id } });
    expect(householdsAfter).toBe(householdsBefore);
    const intruder = await db.guest.findFirst({
      where: { weddingId: fx.weddingA.id, name: "Agent Intrus" },
    });
    expect(intruder).toBeNull();
  });

  test("6. Merge (D-A2) : foyer existant homonyme (trim + casse) → membres ajoutés", async () => {
    // Foyer pré-existant (3 membres, test 2) — le merge ne crée PAS de doublon.
    const result = await executeAiTool(
      "addGuestsBulk",
      {
        guests: [
          {
            householdName: "  famille dupont  ",
            members: [{ name: "Léo Bernard", isChild: true, age: 6 }],
          },
        ],
      },
      ctx
    );

    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({ mergedIntoExisting: 1, createdHouseholds: 0 });

    const duponts = await db.household.findMany({
      where: { weddingId: fx.weddingA.id, name: "Famille Dupont" },
      include: { guests: true },
    });
    expect(duponts).toHaveLength(1); // PAS de doublon créé
    expect(duponts[0].guests).toHaveLength(4); // 3 + Léo Bernard
    const leo = duponts[0].guests.find((g) => g.name === "Léo Bernard");
    expect(leo?.isPrimary).toBe(false); // ajouté non-principal (invariant 4a)
    expect(leo?.isChild).toBe(true);
    expect(leo?.age).toBe(6);
  });

  test("7. Ambiguïté (A1) : 2 foyers homonymes → « Plusieurs foyers correspondent » + IDs", async () => {
    // 1er foyer Martin (via tool → création), 2e DOUBLON via l'action 3b
    // directe (contourne la résolution par nom).
    await executeAiTool(
      "addGuestsBulk",
      { guests: [{ householdName: "Famille Martin", members: [{ name: "Alice Martin" }] }] },
      ctx
    );
    await createHouseholdWithGuests(fx.owner.id, fx.weddingA.id, {
      name: "Famille Martin",
      guests: [{ name: "Bruno Martin" }],
    });

    const result = await executeAiTool(
      "addGuestsBulk",
      { guests: [{ householdName: "Famille Martin", members: [{ name: "Céline" }] }] },
      ctx
    );

    expect(result.ok).toBe(false);
    expect(result.report).toContain("Plusieurs foyers correspondent");
    // Les 2 IDs sont fournis au LLM pour lever l'ambiguïté (A1).
    const martins = await db.household.findMany({
      where: { weddingId: fx.weddingA.id, name: "Famille Martin" },
    });
    expect(martins).toHaveLength(2);
    for (const martin of martins) {
      expect(result.report).toContain(martin.id);
    }
  });
});
