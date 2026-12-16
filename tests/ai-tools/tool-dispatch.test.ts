/**
 * ÉTAPE 7.5-6 — Dispatch executeAiTool (A2)
 *
 * Le modèle peut HALLUCINER un tool call `deleteHousehold` (pattern fréquent
 * de son training) : le dispatcher doit rejeter tout nom hors AI_TOOL_NAMES
 * avec la liste des outils disponibles — et JAMAIS toucher la base.
 *
 * Couverture (1 test) :
 *  1. executeAiTool('deleteHousehold') → ok:false, rapport « Outil inconnu »
 *     + liste des outils disponibles, AUCUNE suppression en DB.
 */

import { beforeAll, describe, expect, test } from "vitest";

import { db } from "@/lib/db";
import { AI_TOOL_NAMES, executeAiTool, type AiToolContext } from "@/lib/ai-tools";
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

  await createHouseholdWithGuests(fx.owner.id, fx.weddingA.id, {
    name: "Famille Cible",
    guests: [{ name: "Cible Principal" }, { name: "Cible Second" }],
  });
});

describe("7.5-6 — dispatch executeAiTool (A2)", () => {
  test("1. deleteHousehold halluciné → rejet « Outil inconnu » + outils disponibles, DB intacte", async () => {
    const result = await executeAiTool("deleteHousehold", {}, ctx);

    expect(result.ok).toBe(false);
    expect(result.report).toContain("Outil inconnu : deleteHousehold");
    expect(result.report).toContain("Outils disponibles :");
    // Tous les outils LÉGITIMES sont listés (le LLM peut se corriger)…
    for (const name of AI_TOOL_NAMES) {
      expect(result.report).toContain(name);
    }
    // …mais la LISTE des outils disponibles n'inclut PAS deleteHousehold
    // (non exposé — le nom n'apparaît que dans le diagnostic « Outil inconnu »).
    const availableList = result.report.split("Outils disponibles :")[1] ?? "";
    expect(availableList).not.toContain("deleteHousehold");

    // Le foyer et ses membres sont INTACTS : aucune suppression n'a eu lieu.
    const household = await db.household.findFirst({
      where: { weddingId: fx.weddingA.id, name: "Famille Cible" },
      include: { guests: true },
    });
    expect(household).not.toBeNull();
    expect(household!.guests).toHaveLength(2);
  });
});
