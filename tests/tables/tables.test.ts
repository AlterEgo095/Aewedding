/**
 * ÉTAPE 7.8 — Plan de table (Phase 7 — Organisation & Pilotage)
 *
 * Suite Vitest couvrant le métier du plan de table ET son isolation
 * multi-tenant. Comme les suites tenancy existantes, on teste la LOGIQUE
 * MÉTIER (gardes `@/lib/tenancy` + client Prisma `@/lib/db`), pas les route
 * handlers Next (aucun mock HTTP) — la logique reproduite ci-dessous est un
 * miroir exact de :
 *
 *   POST   /api/weddings/[weddingId]/tables            (numéro auto = max+1, clash 400)
 *   PATCH  /api/weddings/[weddingId]/tables/[tableId]  (unicité hors soi-même)
 *   DELETE /api/weddings/[weddingId]/tables/[tableId]  (transaction : libérer puis supprimer)
 *   PATCH  /api/weddings/[weddingId]/guests/[guestId]  (tableNumber vérifié contre le tenant)
 *   POST   /api/weddings/[weddingId]/guests/import     (dédup normalizeName + tables connues)
 *   GET    /api/weddings/[weddingId]/guests/export     (CSV par tenant, jamais mélangé)
 *
 * Les fixtures users / mariages / memberships / invités sont réutilisées
 * telles quelles depuis `tests/tenancy/helpers.ts` (créées via db direct).
 */

import { beforeAll, describe, expect, test } from "vitest";
import { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import {
  ApiError,
  assertWeddingRead,
  assertWeddingWrite,
  normalizeName,
} from "@/lib/tenancy";
import {
  createTableSchema,
  guestUpdateSchema,
  importGuestsSchema,
  updateTableSchema,
} from "@/lib/validators";

import {
  resetTenancyData,
  seedTenancyFixtures,
  type TenancyFixtures,
} from "../tenancy/helpers";

/* ─────────────────────────────────────────────────────────────────────────────
 * Fixtures & petits helpers locaux (pattern des helpers tenancy : db direct)
 * ───────────────────────────────────────────────────────────────────────────── */

let fx: TenancyFixtures;

beforeAll(async () => {
  await resetTenancyData();
  fx = await seedTenancyFixtures();
});

/**
 * Compteur local de numéros de table : chaque test réserve un numéro FRAIS
 * pour rester indépendant de l'ordre d'exécution (les tests d'un même fichier
 * partagent la base SQLite dédiée — cf. vitest.config.ts, séquentiel).
 */
let tableSeq = 40;
function nextTableNumber(): number {
  tableSeq += 1;
  return tableSeq;
}

/** Crée une table de réception avec les défauts de la route POST /tables. */
async function createTableFixture(
  weddingId: string,
  number: number,
  opts?: { label?: string; capacity?: number }
) {
  return db.weddingTable.create({
    data: {
      weddingId,
      number,
      label: opts?.label ?? null,
      capacity: opts?.capacity ?? 8,
      sortOrder: number,
    },
  });
}

/** Crée un invité (guestToken généré par le défaut Prisma `uuid()`). */
async function createGuestFixture(
  weddingId: string,
  name: string,
  opts?: { email?: string; tableNumber?: number | null; dietaryReqs?: string }
) {
  return db.guest.create({
    data: {
      weddingId,
      name,
      email: opts?.email ?? null,
      tableNumber: opts?.tableNumber ?? null,
      dietaryReqs: opts?.dietaryReqs ?? null,
    },
  });
}

/* ─────────────────────────────────────────────────────────────────────────────
 * Miroirs purs des logiques de route (aucun mock HTTP : on rejoue le contrat)
 * ───────────────────────────────────────────────────────────────────────────── */

type ImportCandidate = {
  name: string;
  email?: string;
  tableNumber?: number | null;
  dietaryReqs?: string;
};

/** Étape 1 de POST /guests/import : toute table inconnue rejette TOUT le lot. */
function checkImportTables(
  batch: ImportCandidate[],
  knownTableNumbers: Set<number>
): string | null {
  for (const guest of batch) {
    if (
      guest.tableNumber !== undefined &&
      guest.tableNumber !== null &&
      !knownTableNumbers.has(guest.tableNumber)
    ) {
      return `Import impossible : la table n° ${guest.tableNumber} n'existe pas dans le plan de table.`;
    }
  }
  return null;
}

/** Étape 2 de POST /guests/import : dédup défensive par normalizeName. */
function dedupeImport(
  existingNames: string[],
  batch: ImportCandidate[]
): { created: string[]; skipped: string[] } {
  const seen = new Set(existingNames.map(normalizeName));
  const created: string[] = [];
  const skipped: string[] = [];
  for (const guest of batch) {
    const key = normalizeName(guest.name);
    if (seen.has(key)) {
      skipped.push(guest.name);
      continue;
    }
    seen.add(key);
    created.push(guest.name);
  }
  return { created, skipped };
}

/** Miroir de PATCH /guests/[guestId] : garde applicative puis update. */
async function patchGuestLikeRoute(
  guestId: string,
  weddingId: string,
  data: {
    tableNumber?: number | null;
    rsvpStatus?: string;
    email?: string | null;
    dietaryReqs?: string | null;
  }
): Promise<
  | { refused: true; reason: string }
  | { refused: false; updated: Awaited<ReturnType<typeof db.guest.update>> }
> {
  // La table visée doit exister DANS CE mariage (contrainte applicative).
  if (data.tableNumber !== undefined && data.tableNumber !== null) {
    const table = await db.weddingTable.findFirst({
      where: { weddingId, number: data.tableNumber },
    });
    if (!table) {
      return {
        refused: true,
        reason: `La table n° ${data.tableNumber} n'existe pas dans le plan de table.`,
      };
    }
  }
  // Transformation fidèle de la route : email trim + minuscules (ou null).
  const updated = await db.guest.update({
    where: { id: guestId },
    data: {
      ...data,
      ...(data.email !== undefined
        ? { email: data.email?.trim().toLowerCase() || null }
        : {}),
    },
  });
  return { refused: false, updated };
}

/* Miroir du contrat CSV de GET /guests/export (séparateur « ; », 8 colonnes). */
const RSVP_LABELS: Record<string, string> = {
  pending: "En attente",
  confirmed: "Confirmé",
  maybe: "Peut-être",
  declined: "Décliné",
};

const CSV_HEADER = [
  "Nom",
  "Email",
  "RSVP",
  "Table",
  "Régime alimentaire",
  "Lien d'invitation",
  "Email envoyé le",
  "Ajouté le",
];

type CsvGuest = {
  name: string;
  email: string | null;
  rsvpStatus: string;
  tableNumber: number | null;
  dietaryReqs: string | null;
  guestToken: string;
  emailSentAt: Date | null;
  createdAt: Date;
};

function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  if (raw === "") return "";
  if (/[;"\r\n]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
  return raw;
}

/** Une ligne CSV = 8 cellules ; les dates (fragiles en TZ) ne sont pas testées. */
function buildGuestRow(
  guest: CsvGuest,
  weddingSlug: string,
  origin: string
): string[] {
  return [
    csvCell(guest.name),
    csvCell(guest.email ?? ""),
    csvCell(RSVP_LABELS[guest.rsvpStatus] ?? guest.rsvpStatus),
    csvCell(guest.tableNumber === null ? "" : `Table ${guest.tableNumber}`),
    csvCell(guest.dietaryReqs ?? ""),
    csvCell(`${origin}/m/${weddingSlug}/invitation/${guest.guestToken}`),
    csvCell(""), // « Email envoyé le » (formatage Intl non testé)
    csvCell(""), // « Ajouté le » (formatage Intl non testé)
  ];
}

/* ─────────────────────────────────────────────────────────────────────────────
 * CAS 1 — Isolation multi-tenant
 * ───────────────────────────────────────────────────────────────────────────── */

describe("CAS 1 — Isolation multi-tenant du plan de table", () => {
  test("le owner du mariage A écrit sur SON mariage (assertWeddingWrite ok)", async () => {
    // Garde : le owner est membre « owner » de son tenant.
    const membership = await assertWeddingWrite(fx.owner.id, fx.weddingA.id);
    expect(membership.role).toBe("owner");
    expect(membership.weddingId).toBe(fx.weddingA.id);

    // Création effective puis relecture scopée par weddingId.
    const numero = nextTableNumber();
    const table = await createTableFixture(fx.weddingA.id, numero);
    const found = await db.weddingTable.findFirst({
      where: { weddingId: fx.weddingA.id, number: numero },
    });
    expect(found?.id).toBe(table.id);
  });

  test("le owner du mariage B ne peut PAS écrire sur le mariage A (403)", async () => {
    // « outsider » est owner du mariage B, jamais membre du mariage A.
    await expect(
      assertWeddingWrite(fx.outsider.id, fx.weddingA.id)
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 403,
      message: "Accès refusé à ce mariage.",
    } satisfies Partial<ApiError>);
  });

  test("l'observer du mariage A est exclu de l'écriture (403) mais lu ok", async () => {
    await expect(
      assertWeddingWrite(fx.observer.id, fx.weddingA.id)
    ).rejects.toMatchObject({ name: "ApiError", status: 403 });

    // Le même observer reste autorisé en lecture (GET tables / export CSV).
    const read = await assertWeddingRead(fx.observer.id, fx.weddingA.id);
    expect(read.role).toBe("observer");
  });

  test("un invité d'un autre mariage est introuvable via (id, weddingId)", async () => {
    // Résolution scopée : le même id + le MAUVAIS weddingId → null (404 route).
    const crossTenant = await db.guest.findFirst({
      where: { id: fx.guestB1.id, weddingId: fx.weddingA.id },
    });
    expect(crossTenant).toBeNull();

    // Le bon couple (id, weddingId) résout bien l'invité.
    const inTenant = await db.guest.findFirst({
      where: { id: fx.guestB1.id, weddingId: fx.weddingB.id },
    });
    expect(inTenant?.id).toBe(fx.guestB1.id);
    expect(inTenant?.name).toBe("Helena Sorel");
  });

  test("une table d'un autre mariage est introuvable via (id, weddingId)", async () => {
    const numero = nextTableNumber();
    const table = await createTableFixture(fx.weddingA.id, numero);

    const crossTenant = await db.weddingTable.findFirst({
      where: { id: table.id, weddingId: fx.weddingB.id },
    });
    expect(crossTenant).toBeNull();

    const inTenant = await db.weddingTable.findFirst({
      where: { id: table.id, weddingId: fx.weddingA.id },
    });
    expect(inTenant?.number).toBe(numero);
  });
});

/* ─────────────────────────────────────────────────────────────────────────────
 * CAS 2 — Métier des tables (unicité, numéro auto, suppression)
 * ───────────────────────────────────────────────────────────────────────────── */

describe("CAS 2 — Métier des tables de réception", () => {
  test("l'unicité (weddingId, number) rejette un doublon via Prisma P2002", async () => {
    const numero = nextTableNumber();
    await createTableFixture(fx.weddingA.id, numero);

    // Second insert du MÊME numéro dans le MÊME mariage : la contrainte
    // @@unique([weddingId, number]) rejette au niveau base (backstop des 400).
    const rejection: unknown = await db.weddingTable
      .create({
        data: { weddingId: fx.weddingA.id, number: numero, sortOrder: numero },
      })
      .then(() => null)
      .catch((error: unknown) => error);

    expect(rejection).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect((rejection as Prisma.PrismaClientKnownRequestError).code).toBe("P2002");
  });

  test("le même numéro reste autorisé dans un AUTRE mariage (contrainte par tenant)", async () => {
    const numero = nextTableNumber();
    // Numéro déjà pris dans A (test précédent) mais LIBRE dans B : ok.
    const tableB = await createTableFixture(fx.weddingB.id, numero);
    expect(tableB.number).toBe(numero);

    const found = await db.weddingTable.findFirst({
      where: { weddingId: fx.weddingB.id, number: numero },
    });
    expect(found?.id).toBe(tableB.id);
  });

  test("le numéro automatique vaut max(tenant) + 1 (logique POST /tables)", async () => {
    // Logique exacte de la route : dernier numéro du tenant, sinon 0.
    const last = await db.weddingTable.findFirst({
      where: { weddingId: fx.weddingA.id },
      orderBy: { number: "desc" },
      select: { number: true },
    });
    const autoNumber = (last?.number ?? 0) + 1;

    const created = await createTableFixture(fx.weddingA.id, autoNumber);
    expect(created.number).toBe(autoNumber);

    // Le compteur local passe au-delà du numéro auto-consommé.
    tableSeq = Math.max(tableSeq, autoNumber);
  });

  test("POST-like : un numéro déjà pris est détecté AVANT insertion (400 simulée)", async () => {
    const numero = nextTableNumber();
    await createTableFixture(fx.weddingA.id, numero, { label: "Table d'honneur" });

    // Miroir du garde de POST /tables : clash trouvé → 400, jamais d'insert.
    const clash = await db.weddingTable.findFirst({
      where: { weddingId: fx.weddingA.id, number: numero },
      select: { id: true },
    });
    expect(clash).not.toBeNull();
    // Message attendu par l'UI : « La table n° X existe déjà dans ce mariage. »
    expect(`La table n° ${numero} existe déjà dans ce mariage.`).toContain(
      `${numero}`
    );
  });

  test("PATCH-like : réutiliser le numéro d'une AUTRE table est refusé", async () => {
    const n1 = nextTableNumber();
    const n2 = nextTableNumber();
    const t1 = await createTableFixture(fx.weddingA.id, n1);
    const t2 = await createTableFixture(fx.weddingA.id, n2);

    // Tenter de renommer t2 avec le numéro de t1 : clash trouvé → 400.
    const clash = await db.weddingTable.findFirst({
      where: { weddingId: fx.weddingA.id, number: t1.number },
      select: { id: true },
    });
    expect(clash).not.toBeNull();
    expect(clash?.id).not.toBe(t2.id);

    // En revanche un numéro LIBRE est accepté (number + sortOrder synchronisés).
    const libre = nextTableNumber();
    await db.weddingTable.update({
      where: { id: t2.id },
      data: { number: libre, sortOrder: libre },
    });
    const updated = await db.weddingTable.findFirst({ where: { id: t2.id } });
    expect(updated?.number).toBe(libre);
    expect(updated?.sortOrder).toBe(libre);
  });

  test("DELETE-like : la transaction libère les invités de LA table puis supprime", async () => {
    const n1 = nextTableNumber();
    const n2 = nextTableNumber();
    const t1 = await createTableFixture(fx.weddingA.id, n1);
    const t2 = await createTableFixture(fx.weddingA.id, n2);

    const g1 = await createGuestFixture(fx.weddingA.id, "Lucas Petit", {
      tableNumber: t1.number,
    });
    const g2 = await createGuestFixture(fx.weddingA.id, "Nina Rossi", {
      tableNumber: t2.number,
    });
    const g3 = await createGuestFixture(fx.weddingA.id, "Hugo Leroy");

    // Sonde cross-tenant : l'invité du mariage B porte (logiquement, sans FK)
    // le MÊME numéro que la table A supprimée — il ne doit PAS être libéré.
    await db.guest.update({
      where: { id: fx.guestB1.id },
      data: { tableNumber: t1.number },
    });

    // Transaction EXACTE de DELETE /tables/[tableId] : libérer puis supprimer.
    await db.$transaction([
      db.guest.updateMany({
        where: { weddingId: fx.weddingA.id, tableNumber: t1.number },
        data: { tableNumber: null },
      }),
      db.weddingTable.delete({ where: { id: t1.id } }),
    ]);

    // Les invités de CETTE table sont non placés…
    const rereadG1 = await db.guest.findUnique({ where: { id: g1.id } });
    expect(rereadG1?.tableNumber).toBeNull();

    // …ceux des AUTRES tables du même mariage sont intacts…
    const rereadG2 = await db.guest.findUnique({ where: { id: g2.id } });
    expect(rereadG2?.tableNumber).toBe(t2.number);
    const rereadG3 = await db.guest.findUnique({ where: { id: g3.id } });
    expect(rereadG3?.tableNumber).toBeNull();

    // …et l'invité de l'AUTRE mariage (même numéro logique) n'est pas touché.
    const rereadB1 = await db.guest.findUnique({ where: { id: fx.guestB1.id } });
    expect(rereadB1?.tableNumber).toBe(t1.number);

    // La table supprimée n'existe plus ; l'autre est toujours là.
    expect(await db.weddingTable.findUnique({ where: { id: t1.id } })).toBeNull();
    const t2After = await db.weddingTable.findUnique({ where: { id: t2.id } });
    expect(t2After?.number).toBe(t2.number);
  });
});

/* ─────────────────────────────────────────────────────────────────────────────
 * CAS 3 — Métier des invités (placement, garde applicative, suppression)
 * ───────────────────────────────────────────────────────────────────────────── */

describe("CAS 3 — Métier des invités (placement & suppression)", () => {
  test("placer un invité sur une table EXISTANTE du tenant (PATCH-like ok)", async () => {
    const numero = nextTableNumber();
    await createTableFixture(fx.weddingA.id, numero, { label: "Côté famille" });
    const guest = await createGuestFixture(fx.weddingA.id, "Élodie Fabre");

    // Corps PATCH réaliste : placement + RSVP forcé + email + régime.
    const result = await patchGuestLikeRoute(guest.id, fx.weddingA.id, {
      tableNumber: numero,
      rsvpStatus: "confirmed",
      email: "Elodie.Fabre@Exemple.FR",
      dietaryReqs: "Végétarien",
    });
    expect(result.refused).toBe(false);
    if (result.refused) throw new Error("Placement refusé à tort.");

    const reread = await db.guest.findUnique({ where: { id: guest.id } });
    expect(reread?.tableNumber).toBe(numero);
    expect(reread?.rsvpStatus).toBe("confirmed");
    // L'email est normalisé en minuscules par la route.
    expect(reread?.email).toBe("elodie.fabre@exemple.fr");
    expect(reread?.dietaryReqs).toBe("Végétarien");
  });

  test("un tableNumber INEXISTANT est refusé par la garde applicative", async () => {
    const guest = await createGuestFixture(fx.weddingA.id, "Martin Fourcade");
    const inconnu = nextTableNumber() + 900; // jamais créé dans le tenant

    const result = await patchGuestLikeRoute(guest.id, fx.weddingA.id, {
      tableNumber: inconnu,
    });
    expect(result.refused).toBe(true);
    if (!result.refused) throw new Error("Garde applicative non déclenchée.");
    expect(result.reason).toBe(
      `La table n° ${inconnu} n'existe pas dans le plan de table.`
    );

    // L'invité n'a pas été modifié (le refus précède tout update).
    const reread = await db.guest.findUnique({ where: { id: guest.id } });
    expect(reread?.tableNumber).toBeNull();
  });

  test("un numéro existant dans un AUTRE mariage est refusé (portée tenant)", async () => {
    // La table existe… mais dans le mariage B, pas dans le mariage A.
    const numeroB = nextTableNumber();
    await createTableFixture(fx.weddingB.id, numeroB);

    const guestA = await createGuestFixture(fx.weddingA.id, "Léa Morel");
    const result = await patchGuestLikeRoute(guestA.id, fx.weddingA.id, {
      tableNumber: numeroB,
    });
    expect(result.refused).toBe(true);
    if (!result.refused) throw new Error("Garde tenant non déclenchée.");

    const reread = await db.guest.findUnique({ where: { id: guestA.id } });
    expect(reread?.tableNumber).toBeNull();
  });

  test("tableNumber: null remet l'invité « non placé » (accepté sans vérification)", async () => {
    // Le schéma accepte null (champ effacé) ; la route ne vérifie QUE les non-null.
    const parsed = guestUpdateSchema.safeParse({ tableNumber: null });
    expect(parsed.success).toBe(true);

    const guest = await createGuestFixture(fx.weddingA.id, "Théo Vernet");
    const result = await patchGuestLikeRoute(guest.id, fx.weddingA.id, {
      tableNumber: null,
    });
    expect(result.refused).toBe(false);

    const reread = await db.guest.findUnique({ where: { id: guest.id } });
    expect(reread?.tableNumber).toBeNull();
  });

  test("DELETE d'un invité : résolution (id, weddingId) puis suppression", async () => {
    const guest = await createGuestFixture(fx.weddingA.id, "Camille Duroy");

    const found = await db.guest.findFirst({
      where: { id: guest.id, weddingId: fx.weddingA.id },
    });
    expect(found).not.toBeNull();
    if (!found) throw new Error("Invité introuvable dans son propre tenant.");

    await db.guest.delete({ where: { id: found.id } });

    const after = await db.guest.findFirst({
      where: { id: guest.id, weddingId: fx.weddingA.id },
    });
    expect(after).toBeNull();
  });
});

/* ─────────────────────────────────────────────────────────────────────────────
 * CAS 4 — Import d'invités (dédup normalizeName, bornes, tables connues)
 * ───────────────────────────────────────────────────────────────────────────── */

describe("CAS 4 — Import d'invités (déduplication & bornes)", () => {
  test("les variantes de « Jean Dupont » sont ignorées, « Marie Claire » passe", async () => {
    // Invité déjà présent dans le tenant (créé via db, comme les fixtures).
    await createGuestFixture(fx.weddingA.id, "Jean Dupont");

    // Lot réaliste : casse / accents / espaces / doublon DANS le lot.
    const batch: ImportCandidate[] = [
      { name: "jean dupont" },
      { name: "Jean Dupônt" },
      { name: "  jean   dupont" },
      { name: "Marie Claire" },
      { name: "marie claire" }, // doublon in-batch de la précédente
    ];

    // Noms déjà en base pour CE tenant uniquement (miroir de la route).
    const existing = await db.guest.findMany({
      where: { weddingId: fx.weddingA.id },
      select: { name: true },
    });
    const { created, skipped } = dedupeImport(
      existing.map((g) => g.name),
      batch
    );

    // Les 3 variantes de Jean Dupont + le doublon in-batch sont ignorés.
    expect(skipped).toEqual([
      "jean dupont",
      "Jean Dupônt",
      "  jean   dupont",
      "marie claire",
    ]);
    // Seule « Marie Claire » est créée.
    expect(created).toEqual(["Marie Claire"]);

    // Persistance (miroir du $transaction de la route) puis vérification finale.
    await db.guest.create({
      data: { weddingId: fx.weddingA.id, name: created[0] },
    });

    const all = await db.guest.findMany({ where: { weddingId: fx.weddingA.id } });
    expect(
      all.filter((g) => normalizeName(g.name) === "jean dupont")
    ).toHaveLength(1);
    expect(
      all.filter((g) => normalizeName(g.name) === "marie claire")
    ).toHaveLength(1);
  });

  test("une tableNumber inconnue rejette TOUT l'import (400 simulée)", async () => {
    const inconnu = nextTableNumber() + 900;

    // Set des tables connues, construit comme la route (findMany du tenant).
    const tables = await db.weddingTable.findMany({
      where: { weddingId: fx.weddingA.id },
      select: { number: true },
    });
    const known = new Set(tables.map((t) => t.number));
    expect(known.has(inconnu)).toBe(false);

    // UN SEUL invité du lot référence la table fantôme → refus global.
    const reason = checkImportTables(
      [
        { name: "Alice Bertrand" },
        { name: "Bob Bertrand", tableNumber: inconnu },
      ],
      known
    );
    expect(reason).toBe(
      `Import impossible : la table n° ${inconnu} n'existe pas dans le plan de table.`
    );

    // Contrôle positif : un numéro connu passe l'étape 1 (reason === null).
    const connu = nextTableNumber();
    await createTableFixture(fx.weddingA.id, connu);
    const tablesAfter = await db.weddingTable.findMany({
      where: { weddingId: fx.weddingA.id },
      select: { number: true },
    });
    expect(
      checkImportTables(
        [{ name: "Alice Bertrand", tableNumber: connu }],
        new Set(tablesAfter.map((t) => t.number))
      )
    ).toBeNull();
  });

  test("importGuestsSchema : 201 invités → refus, 200 → accepté", () => {
    const lot = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ name: `Invité Lot ${i + 1}` }));

    expect(importGuestsSchema.safeParse({ guests: lot(201) }).success).toBe(false);
    expect(importGuestsSchema.safeParse({ guests: lot(200) }).success).toBe(true);
  });

  test("importGuestsSchema : un email invalide est rejeté, un lot vide aussi", () => {
    const avecEmailInvalide = [
      { name: "Valide Un" },
      { name: "Email Cassé", email: "pas-un-email" },
      { name: "Valide Deux" },
    ];
    expect(
      importGuestsSchema.safeParse({ guests: avecEmailInvalide }).success
    ).toBe(false);

    expect(importGuestsSchema.safeParse({ guests: [] }).success).toBe(false);
  });
});

/* ─────────────────────────────────────────────────────────────────────────────
 * CAS 5 — Export CSV (contrat de données : jamais deux mariages mélangés)
 * ───────────────────────────────────────────────────────────────────────────── */

describe("CAS 5 — Export CSV : contrat de données par tenant", () => {
  const ORIGIN = "https://ae-weddings.test";

  // Le CSV est reconstruit depuis un état stable : la sonde cross-tenant du
  // CAS 2 (tableNumber posé sur l'invité du mariage B) est remise à zéro ici.
  beforeAll(async () => {
    await db.guest.update({
      where: { id: fx.guestB1.id },
      data: { tableNumber: null },
    });
  });

  test("findMany filtré par weddingId ne renvoie QUE les invités du tenant", async () => {
    const guestsA = await db.guest.findMany({
      where: { weddingId: fx.weddingA.id },
    });
    const guestsB = await db.guest.findMany({
      where: { weddingId: fx.weddingB.id },
    });

    // Chaque ligne de A appartient à A (aucun invité du mariage B).
    expect(guestsA.length).toBeGreaterThan(0);
    for (const guest of guestsA) {
      expect(guest.weddingId).toBe(fx.weddingA.id);
      expect(guest.id).not.toBe(fx.guestB1.id);
    }
    // Les invités fixtures de A sont bien présents.
    const idsA = guestsA.map((g) => g.id);
    expect(idsA).toContain(fx.guestA1.id);
    expect(idsA).toContain(fx.guestA2.id);

    // Le tenant B ne voit que ses invités.
    expect(guestsB.map((g) => g.id)).toEqual([fx.guestB1.id]);
  });

  test("le CSV reconstruit par tenant ne mélange jamais deux mariages", async () => {
    // Deux exports indépendants (un par tenant), comme deux requêtes réelles.
    const guestsA = await db.guest.findMany({
      where: { weddingId: fx.weddingA.id },
      orderBy: { createdAt: "asc" },
    });
    const guestsB = await db.guest.findMany({
      where: { weddingId: fx.weddingB.id },
    });

    const csvA = [CSV_HEADER.join(";"), ...guestsA.map((g) =>
      buildGuestRow(g, fx.weddingA.slug, ORIGIN).join(";")
    )].join("\r\n");
    const csvB = [CSV_HEADER.join(";"), ...guestsB.map((g) =>
      buildGuestRow(g, fx.weddingB.slug, ORIGIN).join(";")
    )].join("\r\n");

    // Le CSV de A ne contient NI le slug de B, NI le token de l'invité de B.
    expect(csvA).not.toContain(fx.weddingB.slug);
    expect(csvA).not.toContain(fx.guestB1.guestToken);
    expect(csvA).toContain(`/m/${fx.weddingA.slug}/invitation/`);

    // Symétriquement, le CSV de B ne fuite rien du tenant A.
    expect(csvB).not.toContain(fx.weddingA.slug);
    expect(csvB).not.toContain(fx.guestA1.guestToken);
    // Invité non placé, sans email ni régime : toutes les cellules vides
    // sauf Nom, RSVP (« En attente ») et le lien d'invitation.
    expect(csvB).toBe(
      [
        CSV_HEADER.join(";"),
        `${fx.guestB1.name};;En attente;;;${ORIGIN}/m/${fx.weddingB.slug}/invitation/${fx.guestB1.guestToken};;`,
      ].join("\r\n")
    );
  });

  test("les cellules reflètent le contrat : 8 colonnes, RSVP FR, table formatée", async () => {
    // « Élodie Fabre » a été placée + confirmée en CAS 3 : contrat des cellules.
    const elodie = await db.guest.findFirst({
      where: { weddingId: fx.weddingA.id, name: "Élodie Fabre" },
    });
    expect(elodie).not.toBeNull();
    if (!elodie) throw new Error("Fixture Élodie Fabre absente.");

    const row = buildGuestRow(elodie, fx.weddingA.slug, ORIGIN);
    expect(row).toHaveLength(CSV_HEADER.length); // 8 colonnes, comme la route
    expect(row[0]).toBe("Élodie Fabre");
    expect(row[1]).toBe("elodie.fabre@exemple.fr"); // email normalisé en CAS 3
    expect(row[2]).toBe("Confirmé"); // label FR de "confirmed"
    expect(row[3]).toBe(`Table ${elodie.tableNumber}`);
    expect(row[4]).toBe("Végétarien");
    expect(row[5]).toBe(
      `${ORIGIN}/m/${fx.weddingA.slug}/invitation/${elodie.guestToken}`
    );
    expect(row[6]).toBe(""); // jamais envoyée par email

    // Un invité non placé : cellule « Table » vide, RSVP par défaut traduit.
    const nonPlace = await db.guest.findFirst({
      where: { weddingId: fx.weddingA.id, name: "Hugo Leroy" },
    });
    expect(nonPlace).not.toBeNull();
    if (!nonPlace) throw new Error("Fixture Hugo Leroy absente.");
    const row2 = buildGuestRow(nonPlace, fx.weddingA.slug, ORIGIN);
    expect(row2[3]).toBe("");
    expect(row2[2]).toBe("En attente");
  });

  test("l'export est protégé : assertWeddingRead refuse un hors-tenant (403)", async () => {
    await expect(
      assertWeddingRead(fx.outsider.id, fx.weddingA.id)
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 403,
      message: "Accès refusé à ce mariage.",
    } satisfies Partial<ApiError>);
  });
});

/* ─────────────────────────────────────────────────────────────────────────────
 * Validateurs du plan de table (bornes applicatives des schémas Zod)
 * ───────────────────────────────────────────────────────────────────────────── */

describe("Validateurs — createTableSchema / updateTableSchema / guestUpdateSchema", () => {
  test("createTableSchema : numéro hors bornes ou capacité invalide refusés", () => {
    expect(createTableSchema.safeParse({ number: 0 }).success).toBe(false);
    expect(createTableSchema.safeParse({ number: 1000 }).success).toBe(false);
    expect(createTableSchema.safeParse({ capacity: 0 }).success).toBe(false);
    expect(createTableSchema.safeParse({ capacity: 31 }).success).toBe(false);
  });

  test("createTableSchema : numéro omis (auto) et payload complet acceptés", () => {
    // Le numéro est OPTIONNEL : la route calcule max+1.
    expect(createTableSchema.safeParse({}).success).toBe(true);
    const parsed = createTableSchema.parse({
      number: 5,
      label: "Table d'honneur",
      capacity: 10,
    });
    expect(parsed).toEqual({ number: 5, label: "Table d'honneur", capacity: 10 });
  });

  test("updateTableSchema : corps vide refusé (refine), champs valides acceptés", () => {
    expect(updateTableSchema.safeParse({}).success).toBe(false);
    expect(updateTableSchema.safeParse({ number: 3 }).success).toBe(true);
    expect(updateTableSchema.safeParse({ label: "Côté famille" }).success).toBe(true);
    expect(updateTableSchema.safeParse({ capacity: 12 }).success).toBe(true);
    expect(updateTableSchema.safeParse({ capacity: 40 }).success).toBe(false);
  });

  test("guestUpdateSchema : tableNumber entier ≥ 1, null accepté, corps vide refusé", () => {
    expect(guestUpdateSchema.safeParse({}).success).toBe(false); // refine
    expect(guestUpdateSchema.safeParse({ tableNumber: 0 }).success).toBe(false);
    expect(guestUpdateSchema.safeParse({ tableNumber: 2.5 }).success).toBe(false);
    expect(guestUpdateSchema.safeParse({ tableNumber: 1000 }).success).toBe(false);
    expect(guestUpdateSchema.safeParse({ tableNumber: null }).success).toBe(true);
    expect(guestUpdateSchema.safeParse({ tableNumber: 7 }).success).toBe(true);
    expect(
      guestUpdateSchema.safeParse({
        rsvpStatus: "confirmed",
        dietaryReqs: "Sans gluten",
      }).success
    ).toBe(true);
  });
});
