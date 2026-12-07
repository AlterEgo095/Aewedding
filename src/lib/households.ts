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
  toHouseholdDTO,
} from "@/lib/api-helpers";
import {
  householdCreateSchema,
  householdMoveSchema,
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
 * @returns `{ updatedGuestCount }` — nombre de membres déplacés/libérés
 *          (résultat natif du updateMany).
 */
export async function moveHouseholdToTable(
  userId: string,
  weddingId: string,
  householdId: string,
  tableNumber: number | null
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
