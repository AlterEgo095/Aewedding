import path from "path";

import { defineConfig } from "vitest/config";

/**
 * AE WEDDINGS — Configuration Vitest (Phase 6.5 — Étape 3)
 *
 * Périmètre strict : `tests/` uniquement (le dépôt contient des dossiers
 * tiers git-ignorés sous `_audit/` — jamais scannés grâce à `include`).
 *
 * - Alias `@` → `src/` : identique à tsconfig.json, les tests importent les
 *   modules réels de l'application (graph tenancy → auth → db → Prisma).
 * - `fileParallelism: false` : les suites partagent UNE base SQLite de test
 *   (créée par `tests/setup.ts`) — le parallélisme des fichiers serait
 *   source de collisions de données.
 * - `sequence.sequential` : les tests d'un même fichier s'exécutent en
 *   séquentiel (invariants d'isolation multi-tenant = ordre déterministe).
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
    fileParallelism: false,
    sequence: { sequential: true },
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
