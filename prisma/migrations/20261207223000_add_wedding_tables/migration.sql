-- Migration corrective (CI migrate-check) : la table « wedding_tables »
-- (modèle WeddingTable, Phase 7 — commit 6a95d0b) était déclarée dans
-- prisma/schema.prisma et le miroir SQLite, mais aucune migration
-- PostgreSQL ne la créait — drift détecté par
-- `prisma migrate diff --from-migrations → --to-schema-datamodel` (exit 2).
-- DDL généré par `prisma migrate diff --from-empty` (convention de nommage
-- Prisma exacte : pkey / _wedding_id_idx / _wedding_id_number_key / _fkey).
-- Sur un VPS où la table existerait déjà (db push manuel), NE PAS exécuter :
-- marquer la migration comme appliquée (cf. docs/DEPLOY-VPS.md §8-ter) :
--   prisma migrate resolve --applied 20261207223000_add_wedding_tables

-- CreateTable
CREATE TABLE "wedding_tables" (
    "id" TEXT NOT NULL,
    "wedding_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "label" TEXT,
    "capacity" INTEGER NOT NULL DEFAULT 8,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wedding_tables_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "wedding_tables_wedding_id_idx" ON "wedding_tables"("wedding_id");

-- CreateIndex
CREATE UNIQUE INDEX "wedding_tables_wedding_id_number_key" ON "wedding_tables"("wedding_id", "number");

-- AddForeignKey
ALTER TABLE "wedding_tables" ADD CONSTRAINT "wedding_tables_wedding_id_fkey" FOREIGN KEY ("wedding_id") REFERENCES "weddings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
