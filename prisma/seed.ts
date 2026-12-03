/**
 * AE WEDDINGS — Seed d'amorçage (Phase 1)
 *
 * Crée (ou promeut) le compte SUPER ADMIN de la plateforme.
 * Sans ce compte, personne ne peut créer les mariages ni déléguer la gestion.
 *
 * Exécution : bun prisma/seed.ts
 * Variables d'environnement (optionnelles) :
 *   SUPER_ADMIN_EMAIL    (défaut : admin@aeweddings.app)
 *   SUPER_ADMIN_PASSWORD (défaut : AeWeddings!2025)
 *   SUPER_ADMIN_NAME     (défaut : Super Admin)
 *
 * NB : le hash du mot de passe suit EXACTEMENT le format de src/lib/auth.ts
 * ("salt:hash" scrypt, sel 16 octets, clé 64 octets) afin que la vérification
 * en production fonctionne sans adaptation.
 */

import crypto from "node:crypto";
import { promisify } from "node:util";
import { PrismaClient } from "@prisma/client";

const SCRYPT_KEYLEN = 64;
const scryptAsync = promisify(crypto.scrypt) as (
  password: string,
  salt: string,
  keylen: number
) => Promise<Buffer>;

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN);
  return `${salt}:${derived.toString("hex")}`;
}

const db = new PrismaClient();

async function main() {
  const email = (
    process.env.SUPER_ADMIN_EMAIL ?? "admin@aeweddings.app"
  ).toLowerCase();
  const password = process.env.SUPER_ADMIN_PASSWORD ?? "AeWeddings!2025";
  const name = process.env.SUPER_ADMIN_NAME ?? "Super Admin";

  const passwordHash = await hashPassword(password);

  const admin = await db.user.upsert({
    where: { email },
    update: { role: "super_admin" },
    create: { email, name, passwordHash, role: "super_admin" },
  });

  console.log(
    `[seed] Super Admin prêt : ${admin.email} (rôle : ${admin.role})`
  );
  console.log(
    "[seed] Mot de passe : défini via SUPER_ADMIN_PASSWORD (défaut du seed si non fourni)."
  );
}

main()
  .catch((error) => {
    console.error("[seed] Échec :", error);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
