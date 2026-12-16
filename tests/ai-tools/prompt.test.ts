/**
 * ÉTAPE 7.5-6 — Contrat du prompt système (D-D + A2)
 *
 * Le prompt est une pure fonction : testé directement SANS LLM, sur un
 * snapshot réel (loadWeddingSnapshot — même source que la route /api/chat).
 *
 * Couverture (2 tests) :
 *  1. Keywords OBLIGATOIRES présents : vocabulaire foyer, format
 *     householdName, plan de table, les 3 nouveaux outils (avec leurs
 *     exemples JSON), contexte FOYERS/PLAN enrichi (capacité), règles
 *     surbooking + suppression — le LLM doit pouvoir apprendre les 2
 *     formats d'addGuestsBulk et les outils foyers.
 *  2. `deleteHousehold` ABSENT (sécurité : l'IA ne peut jamais apprendre
 *     l'existence d'un outil de suppression de foyer).
 */

import { beforeAll, describe, expect, test } from "vitest";

import { buildSystemPrompt } from "@/lib/ai-tools";
import { loadWeddingSnapshot } from "@/lib/api-helpers";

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

describe("7.5-6 — prompt système (contrat foyers)", () => {
  test("1. Keywords présents : foyer / householdName / table / 3 outils foyers / contexte / règles", async () => {
    const before = await loadWeddingSnapshot(fx.weddingA.id);
    if (!before) throw new Error("Snapshot weddingA manquant");

    const prompt = buildSystemPrompt({
      before,
      households: [
        {
          id: "hh-context-1",
          name: "Famille Contexte",
          tableNumber: 1,
          memberCount: 3,
          rsvpStatus: "partial",
        },
      ],
      tables: [{ number: 1, label: "Table d'honneur", capacity: 8, seated: 3 }],
    });

    // Vocabulaire foyer + format householdName + plan de table.
    expect(prompt).toContain("foyer");
    expect(prompt).toContain("householdName");
    expect(prompt).toContain("tableNumber");
    expect(prompt).toContain("plan_de_table");
    // Les 3 nouveaux outils sont documentés avec déclencheurs.
    expect(prompt).toContain("moveHouseholdToTable");
    expect(prompt).toContain("reconcileHouseholdTables");
    expect(prompt).toContain("getHouseholdRsvpStatus");
    // Exemples OBLIGATOIRES (D-D) : ajout foyer, placement, stats foyers,
    // réunification.
    expect(prompt).toContain("place la famille Dupont à la table 5");
    expect(prompt).toContain("combien de foyers ont confirmé");
    expect(prompt).toContain("réunifie les placements");
    // Contexte enrichi injecté : foyer + capacité de table visibles.
    expect(prompt).toContain("Famille Contexte");
    expect(prompt).toContain('"capacite":8');
    // Règle surbooking (confirmation avant déplacement en cas de dépassement).
    expect(prompt).toContain("PLACEMENT DES FOYERS");
    // Règle suppression (renvoi dashboard).
    expect(prompt).toContain("SUPPRESSIONS");
  });

  test("2. deleteHousehold ABSENT du prompt (sécurité)", async () => {
    const before = await loadWeddingSnapshot(fx.weddingA.id);
    if (!before) throw new Error("Snapshot weddingA manquant");

    const prompt = buildSystemPrompt({ before });
    expect(prompt).not.toContain("deleteHousehold");
  });
});
