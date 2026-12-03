/**
 * AE WEDDINGS — Test de fumée CI (Phase 6.5 — Étape 2, migré Vitest Étape 3)
 *
 * Objectif : vérifier que le projet s'importe (graph de modules complet :
 * tenancy → auth → db → client Prisma) et que les helpers principaux sont
 * accessibles et fonctionnels.
 *
 * Aucune base de données requise : seuls les exports purs sont exercés.
 * L'isolation multi-tenant réelle est couverte dans `tests/tenancy/`.
 */

import { describe, expect, test } from "vitest";

import {
  ApiError,
  PUBLISHED_FILTER,
  normalizeName,
  slugify,
} from "@/lib/tenancy";
import * as validators from "@/lib/validators";

describe("Smoke CI — le projet s'importe", () => {
  test("tenancy.ts (→ auth → db → Prisma) est importable", () => {
    // L'import en tête de fichier a déjà validé le graph de modules complet.
    expect(typeof ApiError).toBe("function");
    expect(typeof normalizeName).toBe("function");
    expect(typeof slugify).toBe("function");
  });
});

describe("Smoke CI — validators.ts (schémas partagés)", () => {
  test("loginSchema accepte des identifiants valides", () => {
    const parsed = validators.loginSchema.parse({
      email: "marie@exemple.fr",
      password: "mot-de-passe",
    });
    expect(parsed.email).toBe("marie@exemple.fr");
  });

  test("loginSchema refuse un email invalide", () => {
    expect(() =>
      validators.loginSchema.parse({ email: "pas-un-email", password: "x" })
    ).toThrow();
  });
});

describe("Smoke CI — invariants de sécurité tenancy", () => {
  test("PUBLISHED_FILTER : un mariage brouillon ou suspendu n'existe pas", () => {
    // Invariant central du portail public : status="published" ET non suspendu.
    expect(PUBLISHED_FILTER).toEqual({
      status: "published",
      suspendedAt: null,
    });
  });

  test("ApiError est transportable avec son code HTTP", () => {
    const err = new ApiError(404, "Mariage introuvable");
    expect(err.status).toBe(404);
    expect(err.name).toBe("ApiError");
    expect(err.message).toBe("Mariage introuvable");
    expect(err instanceof Error).toBe(true);
  });
});

describe("Smoke CI — helpers de recherche d'invitation", () => {
  test("normalizeName est insensible aux accents et à la casse", () => {
    expect(normalizeName("  Clémence  ")).toBe("clemence");
    expect(normalizeName("ÉLODIE")).toBe("elodie");
  });

  test("slugify produit un slug URL-sûr avec suffixe", () => {
    const slug = slugify("Marie & Jean");
    expect(slug).toMatch(/^marie-jean-[a-z0-9]{4}$/);
  });
});
