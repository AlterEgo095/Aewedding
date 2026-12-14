/**
 * AE WEDDINGS — Server Actions Foyers (Phase 7.5 — modèle Household)
 *
 * Couche métier des foyers : chaque action commence par un garde
 * multi-tenant (`assertWeddingRead` / `assertWeddingWrite` de
 * @/lib/tenancy) AVANT toute requête Prisma — même discipline que les
 * route handlers (src/app/api/**). L'identité de l'utilisateur est passée
 * explicitement (pattern des libs métier : la route ou le contexte appelant
 * fournit `requireUser().id` — cf. ctx des outils IA) ; les suites Vitest
 * appellent ces fonctions directement avec des userId de fixtures, sans
 * mock de session.
 *
 * INVARIANTS Phase 7.5 (cf. prisma/schema.prisma — model Household) :
 *  · le statut RSVP d'un foyer est TOUJOURS calculé à la volée
 *    (computeHouseholdRsvpStatus) — jamais stocké en base ;
 *  · le placement à table reste porté par guests.table_number
 *    (rétrocompatibilité Phase 7) ;
 *  · la suppression d'un foyer cascade ses invités (relation Guest).
 */

import { db } from "@/lib/db";
import {
  ApiError,
  assertWeddingRead,
  assertWeddingWrite,
} from "@/lib/tenancy";
import {
  computeHouseholdRsvpStatus,
  toGuestDTO,
  toHouseholdDTO,
} from "@/lib/api-helpers";
import {
  guestAddSchema,
  householdCreateSchema,
  householdMoveSchema,
  type GuestAddInput,
  type HouseholdCreateInput,
} from "@/lib/validators";
import type { GuestDTO, HouseholdDTO, HouseholdRsvpSummary } from "@/lib/types";

/* ------------------------------------------------------------------ */
/* 3b — createHouseholdWithGuests                                      */
/* ------------------------------------------------------------------ */

/**
 * Crée un foyer ET ses membres en une seule transaction atomique.
 *
 * Garde multi-tenant : PREMIÈRE opération — assertWeddingWrite
 * (owner / planner, observer exclu). Un manager d'un AUTRE mariage
 * reçoit ApiError 403 ; un super_admin passe (bypass modération).
 *
 * Validation : householdCreateSchema AVANT toute écriture — un payload
 * invalide lève ApiError 400 sans laisser la moindre trace en base.
 *
 * Invariants posés à la création :
 *  · `isPrimary = true` sur le PREMIER membre du payload (contact du foyer,
 *    destinataire des emails) — les flags isPrimary éventuellement fournis
 *    dans le payload sont ignorés (la source de vérité est l'ordre) ;
 *  · email du foyer = email du membre principal (s'il existe) ;
 *  · le statut RSVP du DTO retourné est calculé à la volée.
 *
 * @returns HouseholdDTO (invités ordonnés : principal d'abord, puis
 *          chronologique — les membres d'une même transaction peuvent
 *          partager la même milliseconde de created_at).
 */
export async function createHouseholdWithGuests(
  userId: string,
  weddingId: string,
  input: HouseholdCreateInput
): Promise<HouseholdDTO> {
  // 1) Garde multi-tenant — première ligne, avant validation et écriture.
  await assertWeddingWrite(userId, weddingId);

  // 2) Validation Zod du payload AVANT écriture : un payload invalide
  //    ne touche pas la base (aucun foyer ni invité créé).
  const parsed = householdCreateSchema.safeParse(input);
  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues[0]?.message ?? "Payload du foyer invalide."
    );
  }
  const { name, guests } = parsed.data;

  // 3) Transaction atomique : foyer + invités créés ensemble (pas de foyer
  //    orphelin sans membres, pas de membre sans foyer).
  const created = await db.$transaction(async (tx) => {
    return tx.household.create({
      data: {
        weddingId,
        name,
        email: guests[0]?.email ?? null,
        guests: {
          create: guests.map((guest, index) => ({
            weddingId,
            name: guest.name,
            email: guest.email ?? null,
            // Invariant : le premier membre du payload est le contact principal.
            isPrimary: index === 0,
            isChild: guest.isChild ?? false,
            age: guest.age ?? null,
          })),
        },
      },
      include: { guests: true },
    });
  });

  // Ordre d'affichage : principal d'abord, puis chronologique.
  const orderedGuests = [...created.guests].sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });

  return toHouseholdDTO({ ...created, guests: orderedGuests });
}

/* ------------------------------------------------------------------ */
/* 3c — getHouseholdRsvpStatus                                         */
/* ------------------------------------------------------------------ */

/** Statuts RSVP valides — même normalisation que toGuestDTO. */
const RSVP_STATUSES: readonly string[] = [
  "pending",
  "confirmed",
  "declined",
  "maybe",
];

/**
 * Résumé RSVP agrégé d'un foyer — calculé À LA VOLÉE (invariant Phase 7.5 :
 * jamais stocké en base).
 *
 * Pattern de sécurité (même famille que getGuestBySlugAndToken, audité
 * Phase 5) :
 *  1. assertWeddingRead(userId, weddingId) EN PREMIÈRE ligne — aucun lookup
 *     du foyer avant le garde (pas de leak de timing sur l'existence) ;
 *  2. lookup UNIQUE filtré par `{ id: householdId, weddingId }` — un foyer
 *     d'un autre mariage est invisible pour cette requête (isolation portée
 *     par la requête elle-même), statuts inclus (aucune requête secondaire) ;
 *  3. ApiError 404 UNIFORME « Foyer introuvable » — aucune distinction
 *     entre « n'existe pas » et « appartient à un autre mariage » (pas
 *     d'énumération de foyers inter-tenants).
 *
 * « maybe » est compté comme une absence de réponse (pending) ; un statut
 * inattendu en base est traité comme pending (jamais confirmé/décliné par
 * défaut — même comportement que toGuestDTO).
 */
export async function getHouseholdRsvpStatus(
  userId: string,
  weddingId: string,
  householdId: string
): Promise<HouseholdRsvpSummary> {
  // 1) Garde multi-tenant — première ligne absolue, avant tout lookup.
  await assertWeddingRead(userId, weddingId);

  // 2) Lookup unique, filtré par le tenant (isolation portée par la requête).
  const household = await db.household.findFirst({
    where: { id: householdId, weddingId },
    include: { guests: { select: { rsvpStatus: true } } },
  });

  // 3) 404 uniforme : inexistant OU hors-tenant (aucun leak d'existence).
  if (!household) {
    throw new ApiError(404, "Foyer introuvable.");
  }

  // 4) + 5) Calcul à la volée : statut via computeHouseholdRsvpStatus (3a,
  //    réutilisé — logique non dupliquée), comptes dérivés du même tableau.
  const statuses: GuestDTO["rsvpStatus"][] = household.guests.map((guest) =>
    RSVP_STATUSES.includes(guest.rsvpStatus)
      ? (guest.rsvpStatus as GuestDTO["rsvpStatus"])
      : "pending"
  );

  return {
    status: computeHouseholdRsvpStatus(statuses),
    confirmedCount: statuses.filter((s) => s === "confirmed").length,
    pendingCount: statuses.filter(
      (s) => s === "pending" || s === "maybe"
    ).length,
    declinedCount: statuses.filter((s) => s === "declined").length,
    totalCount: statuses.length,
  };
}

/* ------------------------------------------------------------------ */
/* 3d — moveHouseholdToTable                                           */
/* ------------------------------------------------------------------ */

/**
 * Déplace TOUS les membres d'un foyer vers une table du plan de table
 * (`tableNumber` fourni) ou les libère (`tableNumber = null`).
 *
 * Pattern de sécurité (même famille que getHouseholdRsvpStatus) :
 *  1. assertWeddingWrite(userId, weddingId) EN PREMIÈRE ligne — aucun
 *     lookup avant le garde (owner / planner, observer exclu, bypass
 *     super_admin) ;
 *  2. validation Zod (householdMoveSchema : bornes 1-30 ou null) AVANT
 *     toute écriture — un payload invalide ne touche pas la base ;
 *  3. lookup UNIQUE du foyer filtré par `{ id: householdId, weddingId }` →
 *     ApiError 404 UNIFORME « Foyer introuvable » (aucune distinction
 *     entre « n'existe pas » et « hors-tenant », pas d'énumération
 *     inter-tenants) ;
 *  4. DANS la transaction : si `tableNumber !== null`, la WeddingTable
 *     correspondante doit exister dans CE mariage (décision d'architecture
 *     3d — robustesse) ; sinon ApiError 400 « Table {n} introuvable dans
 *     ce mariage. ». Cohérent avec la FK logique `Guest.tableNumber` ↔
 *     `WeddingTable.number` (Phase 7) : la suppression d'une table libère
 *     ses invités — ce contrôle empêche de recréer l'état incohérent
 *     « invités assignés à une table inexistante ». Vérification DANS la
 *     transaction = pas de fenêtre de course (check-then-act atomique) ;
 *  5. `tx.guest.updateMany` déplace tous les membres d'un seul énoncé ;
 *     le `where` porte `householdId` ET `weddingId` (défense en profondeur :
 *     les membres du foyer sont nécessairement du même mariage, la requête
 *     le verrouille quand même).
 *
 * `tableNumber` accepte AUSSI `undefined` (extension Phase 7.5-5) : la route
 * /move transmet le corps brut et UN SEUL safeParse (householdMoveSchema,
 * `tableNumber` nullable non-optionnel) produit l'ApiError 400 — pas de
 * double validation route + lib.
 *
 * @returns `{ updatedGuestCount }` — nombre de membres déplacés/libérés
 *          (résultat natif du updateMany).
 */
export async function moveHouseholdToTable(
  userId: string,
  weddingId: string,
  householdId: string,
  tableNumber: number | null | undefined
): Promise<{ updatedGuestCount: number }> {
  // 1) Garde multi-tenant — première ligne absolue, avant tout lookup.
  await assertWeddingWrite(userId, weddingId);

  // 2) Validation Zod AVANT toute écriture (bornes 1-30 ou null).
  const parsed = householdMoveSchema.safeParse({ householdId, tableNumber });
  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues[0]?.message ?? "Payload du déplacement invalide."
    );
  }

  // 3) Lookup unique du foyer, filtré par le tenant — 404 uniforme.
  const household = await db.household.findFirst({
    where: { id: householdId, weddingId },
    select: { id: true },
  });
  if (!household) {
    throw new ApiError(404, "Foyer introuvable.");
  }

  // 4) + 5) Transaction atomique : existence de la table (contrainte
  //    applicative — pas de FK physique sur le numéro) puis déplacement
  //    de tous les membres du foyer.
  const result = await db.$transaction(async (tx) => {
    if (parsed.data.tableNumber !== null) {
      const table = await tx.weddingTable.findFirst({
        where: { weddingId, number: parsed.data.tableNumber },
        select: { id: true },
      });
      if (!table) {
        throw new ApiError(
          400,
          `Table ${parsed.data.tableNumber} introuvable dans ce mariage.`
        );
      }
    }
    return tx.guest.updateMany({
      where: { householdId, weddingId },
      data: { tableNumber: parsed.data.tableNumber },
    });
  });

  return { updatedGuestCount: result.count };
}

/* ------------------------------------------------------------------ */
/* 4a — addGuestToHousehold                                            */
/* ------------------------------------------------------------------ */

/**
 * Ajoute UN invité à un foyer EXISTANT (Phase 7.5-4a — bouton
 * « Ajouter un invité » du dashboard par foyer).
 *
 * Pattern de sécurité (même famille que moveHouseholdToTable) :
 *  1. assertWeddingWrite(userId, weddingId) EN PREMIÈRE ligne — aucun
 *     lookup avant le garde (owner / planner, observer exclu, bypass
 *     super_admin) ;
 *  2. validation Zod (guestAddSchema : identité + isChild/age +
 *     householdId cuid) AVANT toute écriture — un payload invalide ne
 *     touche pas la base ;
 *  3. lookup UNIQUE du foyer filtré par `{ id: householdId, weddingId }` →
 *     ApiError 404 UNIFORME « Foyer introuvable » (aucune distinction
 *     entre « n'existe pas » et « hors-tenant », pas d'énumération
 *     inter-tenants) ;
 *  4. transaction atomique : création du Guest rattaché au foyer, avec
 *     `isPrimary: false` FORCÉ (le contact principal d'un foyer est posé
 *     à la création et ne change pas via cet ajout) ;
 *  5. guestToken : aucune génération côté action — le schéma Prisma porte
 *     `@default(uuid())` (vérifié par assertion dans tests/households/
 *     household-crud.test.ts, décision P1).
 *
 * L'email du foyer n'est PAS modifié (il reste celui posé à la création).
 *
 * @returns GuestDTO (champs foyer isPrimary/isChild/age remplis).
 */
export async function addGuestToHousehold(
  userId: string,
  weddingId: string,
  householdId: string,
  // Nullabilité alignée sur guestAddSchema (guestSchema : email/age
  // nullable + optional) — l'action normalise vers null à l'écriture.
  guestInput: {
    name: string;
    email?: string | null;
    isChild?: boolean;
    age?: number | null;
  }
): Promise<GuestDTO> {
  // 1) Garde multi-tenant — première ligne absolue, avant tout lookup.
  await assertWeddingWrite(userId, weddingId);

  // 2) Validation Zod AVANT toute écriture — householdId est validé dans le
  //    MÊME safeParse (décision D4 : guestAddSchema = guestSchema.omit
  //    ({ isPrimary }) + householdId cuid).
  const parsed = guestAddSchema.safeParse({ ...guestInput, householdId });
  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues[0]?.message ?? "Payload de l'invité invalide."
    );
  }

  // 3) Lookup unique du foyer, filtré par le tenant — 404 uniforme.
  const household = await db.household.findFirst({
    where: { id: householdId, weddingId },
    select: { id: true },
  });
  if (!household) {
    throw new ApiError(404, "Foyer introuvable.");
  }

  // 4) Transaction atomique : le guest est créé rattaché au foyer,
  //    isPrimary FORCÉ à false (invariant — cf. docstring).
  const created = await db.$transaction(async (tx) =>
    tx.guest.create({
      data: {
        weddingId,
        householdId,
        name: parsed.data.name,
        email: parsed.data.email ?? null,
        isPrimary: false,
        isChild: parsed.data.isChild ?? false,
        age: parsed.data.age ?? null,
      },
    })
  );

  // 5) Sérialisation : toGuestDTO remplit isPrimary / isChild / age.
  return toGuestDTO(created);
}

/* ------------------------------------------------------------------ */
/* 4a — deleteHousehold                                                */
/* ------------------------------------------------------------------ */

/**
 * Supprime un foyer ET tous ses membres (cascade explicite, Phase 7.5-4a —
 * bouton « Supprimer le foyer » du dashboard par foyer).
 *
 * Pattern de sécurité (même famille que moveHouseholdToTable) :
 *  1. assertWeddingWrite(userId, weddingId) EN PREMIÈRE ligne ;
 *  2. lookup UNIQUE du foyer filtré par `{ id: householdId, weddingId }` →
 *     ApiError 404 UNIFORME ;
 *  3. transaction atomique : guest.deleteMany portant `householdId` ET
 *     `weddingId` (défense en profondeur : les membres du foyer sont
 *     nécessairement du même mariage, la requête le verrouille quand
 *     même), PUIS household.delete. La relation Prisma onDelete: Cascade
 *     aurait suffi, mais le deleteMany explicite renvoie le NOMBRE de
 *     membres supprimés (charge utile du retour UI).
 *
 * Cas limite DÉLIBÉRÉ : un foyer vide (0 membre) se supprime sans erreur —
 * `deletedGuestCount = 0`, aucun throw (cohérent avec l'UI qui liste les
 * foyers quel que soit leur effectif).
 *
 * @returns `{ deletedGuestCount }` — nombre de membres supprimés avec le
 *          foyer (0 pour un foyer vide).
 */
export async function deleteHousehold(
  userId: string,
  weddingId: string,
  householdId: string
): Promise<{ deletedGuestCount: number }> {
  // 1) Garde multi-tenant — première ligne absolue, avant tout lookup.
  await assertWeddingWrite(userId, weddingId);

  // 2) Lookup unique du foyer, filtré par le tenant — 404 uniforme.
  const household = await db.household.findFirst({
    where: { id: householdId, weddingId },
    select: { id: true },
  });
  if (!household) {
    throw new ApiError(404, "Foyer introuvable.");
  }

  // 3) Transaction atomique : membres d'abord (compte), puis foyer.
  const deletedGuestCount = await db.$transaction(async (tx) => {
    const removed = await tx.guest.deleteMany({
      where: { householdId, weddingId },
    });
    await tx.household.delete({ where: { id: household.id } });
    return removed.count;
  });

  return { deletedGuestCount };
}

/* ------------------------------------------------------------------ */
/* 5 — reconcileHouseholdTables                                        */
/* ------------------------------------------------------------------ */

/**
 * Réunifie les foyers DISPERSÉS d'un mariage (Phase 7.5-5, décision D-B) —
 * héritage de Phase 7 où le placement individuel a pu séparer les membres
 * d'un même foyer sur plusieurs tables (ou « table + non placé »).
 *
 * DÉFINITION « dispersé » (règle Étape 5) : les membres du foyer portent
 * ≥ 2 valeurs DISTINCTES de `tableNumber`, `null` comptant comme une valeur
 * (ex. {1, 3} dispersé ; {1, 1} cohérent ; {null, null} cohérent ; {1, null}
 * dispersé).
 *
 * TABLE CIBLE (déterministe, règle A5) :
 *  · la table du membre PRINCIPAL (`isPrimary`) SI NON-NULL — le primary est
 *    TOUJOURS la référence de réunification, quelle que soit la fréquence des
 *    autres tables (ex. Jean@1, Marie@2, Paul@3 → cible 1 : le primary
 *    gagne, pas la table la plus fréquente) ;
 *  · SINON la table la plus fréquente parmi les membres ; en cas d'ÉGALITÉ,
 *    le PLUS PETIT numéro (déterministe, pas d'ambiguïté).
 *
 * SKIP (foyer laissé INTACT, non compté dans le retour) :
 *  · foyer cohérent (1 seule valeur distincte) ou vide ;
 *  · table cible qui n'existe plus dans ce mariage (supprimée depuis Phase 7)
 *    — on ne recrée pas l'état « invités sur table inexistante ».
 *
 * Pattern de sécurité (même discipline que moveHouseholdToTable) :
 *  1. assertWeddingWrite(userId, weddingId) EN PREMIÈRE ligne (observer
 *     exclu, bypass super_admin) ;
 *  2. lecture en 2 requêtes plates (foyers+membres, numéros de tables
 *     existantes) — la décision de réunification est calculée en JS ;
 *  3. UNE SEULE transaction contenant N `updateMany` sur
 *     `{ householdId, weddingId }` (défense en profondeur, même where que
 *     moveHouseholdToTable) — atomicité : tout ou rien ;
 *  4. garde-fou volumétrique (A6) : si N > 50, `console.warn` avec le
 *     nombre de foyers traités (signal de diagnostic post-déploiement,
 *     SANS blocage ni chunking — feature creep interdit).
 *
 * IDEMPOTENT : un deuxième appel consécutif renvoie
 * `{ reconciledHouseholds: 0 }` (plus aucun foyer dispersé).
 *
 * @returns `{ reconciledHouseholds }` — nombre de foyers réellement réunifiés.
 */
export async function reconcileHouseholdTables(
  userId: string,
  weddingId: string
): Promise<{ reconciledHouseholds: number }> {
  // 1) Garde multi-tenant — première ligne absolue, avant toute lecture.
  await assertWeddingWrite(userId, weddingId);

  // 2) Lecture plate du décor : foyers + membres (tableNumber / isPrimary
  //    uniquement) et numéros de tables EXISTANTES du mariage.
  const [households, existingTables] = await Promise.all([
    db.household.findMany({
      where: { weddingId },
      select: {
        id: true,
        guests: {
          select: { tableNumber: true, isPrimary: true },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        },
      },
    }),
    db.weddingTable.findMany({
      where: { weddingId },
      select: { number: true },
    }),
  ]);
  const existingNumbers = new Set(existingTables.map((t) => t.number));

  // 3) Décision en JS : pour chaque foyer, dispersé ? table cible ?
  const moves: { householdId: string; target: number }[] = [];
  for (const household of households) {
    const members = household.guests;
    if (members.length < 2) continue; // foyer vide ou mono-membre : jamais dispersé

    const distinct = new Set(members.map((m) => m.tableNumber));
    if (distinct.size < 2) continue; // cohérent (y compris tout null)

    // Règle A5 : le PRIMARY est la référence s'il a une table.
    const primary = members.find((m) => m.isPrimary);
    let target: number | null = primary?.tableNumber ?? null;

    if (target === null) {
      // Sinon : table la plus fréquente ; égalité → PLUS PETIT numéro.
      const counts = new Map<number, number>();
      for (const m of members) {
        if (m.tableNumber === null) continue;
        counts.set(m.tableNumber, (counts.get(m.tableNumber) ?? 0) + 1);
      }
      if (counts.size === 0) continue; // tout null + 1 seule valeur distincte impossible ici (défense)
      let best = -1;
      let bestCount = -1;
      for (const [number, count] of counts) {
        if (count > bestCount || (count === bestCount && number < best)) {
          best = number;
          bestCount = count;
        }
      }
      target = best;
    }

    if (target === null) continue;
    // Skip si la table cible n'existe plus (foyer laissé intact).
    if (!existingNumbers.has(target)) continue;

    moves.push({ householdId: household.id, target });
  }

  if (moves.length === 0) {
    return { reconciledHouseholds: 0 };
  }

  // 4) UNE SEULE transaction : N updateMany — tout ou rien.
  await db.$transaction(async (tx) => {
    for (const move of moves) {
      await tx.guest.updateMany({
        where: { householdId: move.householdId, weddingId },
        data: { tableNumber: move.target },
      });
    }
  });

  // 5) Garde-fou volumétrique A6 : signal de diagnostic, sans blocage.
  if (moves.length > 50) {
    console.warn(
      `[reconcile] ${moves.length} foyers réunifiés en une seule transaction (>50) — surveiller la latence de la requête.`
    );
  }

  return { reconciledHouseholds: moves.length };
}
