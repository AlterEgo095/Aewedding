/**
 * AE WEDDINGS — Helpers des suites d'isolation multi-tenant (Étape 3)
 *
 * Chaque suite d'isolation repart d'une base PROPRE :
 *  - `resetTenancyData()` vide les tables métier + membres + utilisateurs
 *    (ordre respectant les clés étrangères) ;
 *  - `seedTenancyFixtures()` installe le décor de référence :
 *
 *      Mariage A « demo »      PUBLIÉ   → portail public servi
 *      Mariage B « hidden »    BROUILLON → n'existe pas pour l'extérieur
 *      Mariage C « suspended » PUBLIÉ puis SUSPENDU → n'existe plus
 *
 *      user-olga    → owner      du mariage A
 *      user-marc    → planner    du mariage A
 *      user-lise    → observer   du mariage A
 *      user-hors    → membre     du mariage B UNIQUEMENT (hors-tenant)
 *      user-admin   → super_admin plateforme (bypass)
 *
 *      Invités A : Clémence Dubois (token A-1), Gauthier Martin (token A-2)
 *      Invité B : Helena Sorel (token B-1) — cross-tenant à rejeter sur A
 */

import { db } from "@/lib/db";

/** Vide toutes les tables porteuses de données tenant (ordre FK safe). */
export async function resetTenancyData(): Promise<void> {
  await db.guest.deleteMany({});
  await db.invitation.deleteMany({});
  await db.media.deleteMany({});
  await db.programEvent.deleteMany({});
  await db.aiMessage.deleteMany({});
  await db.weddingMember.deleteMany({});
  await db.session.deleteMany({});
  await db.wedding.deleteMany({});
  await db.user.deleteMany({});
}

export type TenancyFixtures = {
  weddingA: { id: string; slug: string };
  weddingB: { id: string; slug: string };
  weddingC: { id: string; slug: string };
  owner: { id: string };
  planner: { id: string };
  observer: { id: string };
  outsider: { id: string };
  superAdmin: { id: string };
  guestA1: { id: string; name: string; guestToken: string };
  guestA2: { id: string; name: string; guestToken: string };
  guestB1: { id: string; name: string; guestToken: string };
};

const TOKEN_A1 = "tenancy-token-a1-0123456789";
const TOKEN_A2 = "tenancy-token-a2-0123456789";
const TOKEN_B1 = "tenancy-token-b1-0123456789";

/** Hash factice — format "salt:hash" attendu par le schéma (jamais vérifié ici). */
const FAKE_PASSWORD_HASH = "tests:salt:hash-not-verified";

/** Installe le décor multi-tenant de référence (cf. en-tête du fichier). */
export async function seedTenancyFixtures(): Promise<TenancyFixtures> {
  const suffix = `${Date.now()}-fixtures`;

  const [owner, planner, observer, outsider, superAdmin] = await Promise.all([
    db.user.create({
      data: {
        email: `olga-owner-${suffix}@test.local`,
        role: "manager",
        passwordHash: FAKE_PASSWORD_HASH,
      },
    }),
    db.user.create({
      data: {
        email: `marc-planner-${suffix}@test.local`,
        role: "manager",
        passwordHash: FAKE_PASSWORD_HASH,
      },
    }),
    db.user.create({
      data: {
        email: `lise-observer-${suffix}@test.local`,
        role: "manager",
        passwordHash: FAKE_PASSWORD_HASH,
      },
    }),
    db.user.create({
      data: {
        email: `hors-tenant-${suffix}@test.local`,
        role: "manager",
        passwordHash: FAKE_PASSWORD_HASH,
      },
    }),
    db.user.create({
      data: {
        email: `admin-${suffix}@test.local`,
        role: "super_admin",
        passwordHash: FAKE_PASSWORD_HASH,
      },
    }),
  ]);

  const [weddingA, weddingB, weddingC] = await Promise.all([
    db.wedding.create({
      data: {
        name: "Marie & Jean",
        slug: `demo-${suffix}`,
        ownerId: owner.id,
        status: "published",
        members: {
          create: [
            { userId: owner.id, role: "owner" },
            { userId: planner.id, role: "planner" },
            { userId: observer.id, role: "observer" },
          ],
        },
        guests: {
          create: [
            { name: "Clémence Dubois", guestToken: TOKEN_A1 },
            { name: "Gauthier Martin", guestToken: TOKEN_A2 },
          ],
        },
      },
      include: { guests: true },
    }),
    db.wedding.create({
      data: {
        name: "Helena & Paul",
        slug: `hidden-${suffix}`,
        ownerId: outsider.id,
        status: "draft",
        members: { create: [{ userId: outsider.id, role: "owner" }] },
        guests: {
          create: [{ name: "Helena Sorel", guestToken: TOKEN_B1 }],
        },
      },
      include: { guests: true },
    }),
    db.wedding.create({
      data: {
        name: "Nour & Karim",
        slug: `suspended-${suffix}`,
        ownerId: owner.id,
        status: "published",
        suspendedAt: new Date(),
        members: { create: [{ userId: owner.id, role: "owner" }] },
      },
    }),
  ]);

  const [guestA1, guestA2, guestB1] = [
    weddingA.guests.find((g) => g.guestToken === TOKEN_A1),
    weddingA.guests.find((g) => g.guestToken === TOKEN_A2),
    weddingB.guests.find((g) => g.guestToken === TOKEN_B1),
  ];

  if (!guestA1 || !guestA2 || !guestB1) {
    throw new Error("Fixtures incomplètes : invités non créés.");
  }

  return {
    weddingA: { id: weddingA.id, slug: weddingA.slug },
    weddingB: { id: weddingB.id, slug: weddingB.slug },
    weddingC: { id: weddingC.id, slug: weddingC.slug },
    owner: { id: owner.id },
    planner: { id: planner.id },
    observer: { id: observer.id },
    outsider: { id: outsider.id },
    superAdmin: { id: superAdmin.id },
    guestA1: {
      id: guestA1.id,
      name: guestA1.name,
      guestToken: guestA1.guestToken,
    },
    guestA2: {
      id: guestA2.id,
      name: guestA2.name,
      guestToken: guestA2.guestToken,
    },
    guestB1: {
      id: guestB1.id,
      name: guestB1.name,
      guestToken: guestB1.guestToken,
    },
  };
}
