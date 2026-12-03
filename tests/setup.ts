/**
 * AE WEDDINGS — Setup global Vitest (Phase 6.5 — Étape 3)
 *
 * Ce fichier s'exécute AVANT l'import des modules de test : il doit donc
 * définir DATABASE_URL AVANT l'instanciation du PrismaClient (qui lit
 * l'environnement à son chargement via `@/lib/db`).
 *
 * Stratégie :
 *  1. DATABASE_URL → base SQLite DÉDIÉE aux tests (chemin ABSOLU pour
 *     échapper aux règles de résolution de chemins relatifs de Prisma) ;
 *  2. suppression du fichier DB résiduel (run précédent) ;
 *  3. `prisma db push` du MIROIR SQLite → schéma exact de production ;
 *  4. la génération du client Prisma n'est PAS faite ici : elle est
 *     requise en amont (CI job `test` la fait ; en local, `bun run
 *     db:generate:sqlite` une fois après l'installation).
 *
 * Aucun seed ici : chaque suite d'isolation crée ses fixtures dans un
 * beforeAll (cf. `tests/tenancy/helpers.ts`) et repart d'une base propre.
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// 1. Base de test dédiée — ABSOLUE, hors des dossiers servis par Next.
//    NB : `import.meta.dirname` (Node 20.11+) — les setup files Vitest sont
//    exécutés en ESM, `__dirname` n'y est pas défini.
const TEST_DB_PATH = path.resolve(import.meta.dirname, ".tenancy-test.db");
process.env.DATABASE_URL = `file:${TEST_DB_PATH}`;

// 2. Fichier résiduel supprimé : on repart toujours d'un schéma neuf
//    (évite tout drift "db push" ↔ données d'un run précédent).
fs.rmSync(TEST_DB_PATH, { force: true });
fs.rmSync(`${TEST_DB_PATH}-journal`, { force: true });

// 3. Schéma = miroir SQLite canonique (identique au PostgreSQL de prod).
//    `--skip-generate` : le client est déjà généré (postinstall / CI).
execSync(
  "bunx prisma db push --skip-generate --schema prisma/schema.sqlite.prisma",
  {
    stdio: "ignore",
    env: process.env,
    cwd: path.resolve(import.meta.dirname, ".."),
  }
);
