/**
 * ÉTAPE 7.5-6 — getWeddingStats enrichi FOYERS (D-C, rétrocompatibilité)
 *
 * Couverture (2 tests) :
 *  1. Retour enrichi : data contient totalHouseholds, householdsByStatus
 *     (via computeHouseholdRsvpStatus réutilisé), childrenCount,
 *     mealChoiceBreakdown ; le rapport traduit ces chiffres en français.
 *  2. Rétrocompatibilité : toutes les lignes du rapport Phase 6 restent
 *     présentes (invités, taux, emails, invitations/programme/photos).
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

beforeAll(async () => {
  await resetTenancyData();
  fx = await seedTenancyFixtures();

  const before = await loadWeddingSnapshot(fx.weddingA.id);
  if (!before) throw new Error("Snapshot weddingA manquant");
  ctx = { weddingId: fx.weddingA.id, userId: fx.owner.id, before, origin: null };

  // Foyer « all confirmed » (2 membres confirmés).
  const confirmedHousehold = await createHouseholdWithGuests(fx.owner.id, fx.weddingA.id, {
    name: "Famille Confirmée",
    guests: [{ name: "Hélène Sure" }, { name: "Victor Sure" }],
  });
  for (const guest of confirmedHousehold.guests) {
    await db.guest.update({ where: { id: guest.id }, data: { rsvpStatus: "confirmed" } });
  }

  // Foyer « partial » (1 confirmé, 1 décliné).
  const partialHousehold = await createHouseholdWithGuests(fx.owner.id, fx.weddingA.id, {
    name: "Famille Mitigée",
    guests: [{ name: "Ida Mit" }, { name: "Jonas Refus" }],
  });
  await db.guest.update({
    where: { id: partialHousehold.guests[0].id },
    data: { rsvpStatus: "confirmed" },
  });
  await db.guest.update({
    where: { id: partialHousehold.guests[1].id },
    data: { rsvpStatus: "declined" },
  });

  // Orphelins : 1 enfant (isChild) avec choix de repas + 1 adulte végétarien.
  await db.guest.create({
    data: {
      weddingId: fx.weddingA.id,
      name: "Enfant Solo",
      isChild: true,
      age: 5,
      mealChoice: "menu enfant",
    },
  });
  await db.guest.create({
    data: {
      weddingId: fx.weddingA.id,
      name: "Adulte Végé",
      mealChoice: "végétarien",
    },
  });
});

describe("7.5-6 — getWeddingStats enrichi", () => {
  test("1. Retour enrichi : foyers par statut, enfants, repas (data + report)", async () => {
    const result = await executeAiTool("getWeddingStats", {}, ctx);

    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({
      totalHouseholds: 2,
      householdsByStatus: {
        all_confirmed: 1,
        partial: 1,
        none_confirmed: 0,
        all_declined: 0,
      },
      childrenCount: 1,
    });
    const meals = result.data?.mealChoiceBreakdown as Record<string, number>;
    expect(meals["menu enfant"]).toBe(1);
    expect(meals["végétarien"]).toBe(1);

    // Le rapport traduit l'enrichissement (lignes ajoutées au Phase 6).
    expect(result.report).toContain("- Foyers : 2 au total — 1 tous confirmés, 1 partiels, 0 sans confirmation, 0 tous déclinés.");
    expect(result.report).toContain("- Enfants : 1.");
    // L'ordre des entrées du groupBy n'est pas garanti : on vérifie chaque
    // modalité individuellement (les orphelins sans choix → « non précisé »).
    expect(result.report).toContain("- Choix de repas :");
    expect(result.report).toContain("menu enfant 1");
    expect(result.report).toContain("végétarien 1");
  });

  test("2. Rétrocompatibilité : toutes les lignes Phase 6 du rapport restent présentes", async () => {
    const result = await executeAiTool("getWeddingStats", {}, ctx);

    expect(result.ok).toBe(true);
    expect(result.report).toContain("Statistiques du mariage :");
    expect(result.report).toContain("- Invités : ");
    expect(result.report).toContain("- Taux de réponse : ");
    expect(result.report).toContain("- Emails d'invitation envoyés : ");
    expect(result.report).toContain("- Invitations créées : ");
    // La ligne invités conserve son format exact Phase 6 (5 sous-compteurs).
    expect(result.report).toMatch(/- Invités : \d+ au total — \d+ confirment, \d+ déclinent, \d+ peuvent-être, \d+ sans réponse\./);
    expect(result.report).toMatch(/- Taux de réponse : \d+% \(\d+\/\d+\)\./);
  });
});
