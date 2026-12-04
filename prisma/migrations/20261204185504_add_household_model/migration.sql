-- AlterTable
ALTER TABLE "guests" ADD COLUMN     "age" INTEGER,
ADD COLUMN     "household_id" TEXT,
ADD COLUMN     "is_child" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_primary" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "meal_choice" TEXT,
ADD COLUMN     "needs_childcare" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "needs_highchair" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "households" (
    "id" TEXT NOT NULL,
    "wedding_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "linked_household_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "households_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "households_wedding_id_idx" ON "households"("wedding_id");

-- CreateIndex
CREATE INDEX "households_linked_household_id_idx" ON "households"("linked_household_id");

-- CreateIndex
CREATE INDEX "guests_household_id_idx" ON "guests"("household_id");

-- AddForeignKey
ALTER TABLE "households" ADD CONSTRAINT "households_wedding_id_fkey" FOREIGN KEY ("wedding_id") REFERENCES "weddings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "households" ADD CONSTRAINT "households_linked_household_id_fkey" FOREIGN KEY ("linked_household_id") REFERENCES "households"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guests" ADD CONSTRAINT "guests_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

