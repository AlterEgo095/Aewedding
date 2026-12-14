/**
 * AE WEDDINGS — Regroupement « unités de placement » du plan de table
 * (Phase 7.5-5 — foyers, blocs insécables)
 *
 * Helper PUR (aucun accès DB, aucune mutation) : transforme la charge utile
 * de GET /api/weddings/[weddingId]/households (HouseholdsResponse) en UNITÉS
 * de placement consommables par l'UI :
 *  · HouseholdUnit — un foyer ENTIER (bloc insécable : l'UI ne propose
 *    JAMAIS de déplacement individuel d'un membre de foyer, décision D-A) ;
 *  · OrphanUnit — un invité sans foyer (householdId null), déplaçable
 *    individuellement via PATCH /api/guests/[guestId] (comportement Phase 7
 *    conservé pour les orphelins).
 *
 * La RÈGLE DE TABLE CIBLE est ALIGNÉE sur reconcileHouseholdTables
 * (src/lib/households.ts, règle A5 — même algorithme, deux usages) :
 *  · la table du membre principal (`isPrimary`) SI NON-NULL — le primary est
 *    toujours la référence de réunification, quelle que soit la fréquence des
 *    autres tables (ex. Jean@1, Marie@2, Paul@3 → cible 1) ;
 *  · sinon la table la plus fréquente parmi les membres ; en cas d'ÉGALITÉ,
 *    le PLUS PETIT numéro (déterministe) ;
 *  · sinon null (foyer non placé).
 *
 * DISPERSION (définition Étape 5) : ≥ 2 valeurs distinctes de `tableNumber`
 * parmi les membres, `null` comptant comme une valeur. Un foyer dispersé
 * (héritage Phase 7) est affiché À SA TABLE CIBLE avec le badge « Placement
 * dispersé » tant que la réunification D-B n'a pas tourné.
 *
 * DÉCLINÉS (D-C) : un foyer « all_declined » reste VISIBLE mais GRISÉ et est
 * HORS calcul de remplissage — `seatCount` compte uniquement les membres NON
 * déclinés (places réellement consommées).
 */

import type {
  GuestDTO,
  HouseholdRsvpStatus,
  HouseholdsResponse,
  TableDTO,
} from "@/lib/types";

/** Unité de placement d'un FOYER ENTIER (bloc insécable, décision D-A). */
export type HouseholdUnit = {
  kind: "household";
  householdId: string;
  name: string;
  /** Statut RSVP agrégé du foyer (calculé à la volée par l'API 4a). */
  rsvpStatus: HouseholdRsvpStatus;
  /** Membres du foyer (principal d'abord, puis chronologique — ordre API). */
  guests: GuestDTO[];
  /** Table cible du foyer (règle A5 alignée sur reconcileHouseholdTables). */
  tableNumber: number | null;
  /** ≥ 2 valeurs distinctes de tableNumber (null comptant comme une valeur). */
  dispersed: boolean;
  /** Tous les membres déclinés → grisée, hors remplissage (D-C). */
  allDeclined: boolean;
  /** Nombre de membres NON déclinés (places réellement consommées). */
  seatCount: number;
};

/** Unité de placement d'un invité SANS foyer (déplaçable individuellement). */
export type OrphanUnit = {
  kind: "orphan";
  guestId: string;
  name: string;
  rsvpStatus: GuestDTO["rsvpStatus"];
  guest: GuestDTO;
  tableNumber: number | null;
  /** false — un orphelin seul n'est jamais « dispersé » (pas un foyer). */
  dispersed: boolean;
  allDeclined: boolean;
  seatCount: number;
};

export type SeatingUnits = {
  households: HouseholdUnit[];
  orphans: OrphanUnit[];
};

/** Union discriminée consommée par l'UI (kind: "household" | "orphan"). */
export type SeatingUnit = HouseholdUnit | OrphanUnit;

/**
 * Table cible d'un foyer — règle A5, MÊME algorithme que
 * reconcileHouseholdTables : primary prioritaire, sinon la plus fréquente,
 * égalité → plus petit numéro, sinon null.
 */
export function householdTargetTable(guests: GuestDTO[]): number | null {
  const primary = guests.find((g) => g.isPrimary);
  if (primary && primary.tableNumber !== null) return primary.tableNumber;

  const counts = new Map<number, number>();
  for (const g of guests) {
    if (g.tableNumber === null) continue;
    counts.set(g.tableNumber, (counts.get(g.tableNumber) ?? 0) + 1);
  }
  if (counts.size === 0) return null;
  let best = -1;
  let bestCount = -1;
  for (const [number, count] of counts) {
    if (count > bestCount || (count === bestCount && number < best)) {
      best = number;
      bestCount = count;
    }
  }
  return best;
}

/** ≥ 2 valeurs distinctes de tableNumber (null comptant comme une valeur). */
export function isDispersed(guests: GuestDTO[]): boolean {
  return new Set(guests.map((g) => g.tableNumber)).size >= 2;
}

/**
 * Regroupe la charge utile « foyers » en unités de placement. Les foyers et
 * les orphelins restent dans DEUX listes séparées (l'UI les affiche
 * différemment : bloc insécable vs déplacement individuel).
 */
export function groupHouseholdUnits(response: HouseholdsResponse): SeatingUnits {
  const households: HouseholdUnit[] = response.households.map((household) => {
    const guests = household.guests;
    return {
      kind: "household",
      householdId: household.id,
      name: household.name,
      rsvpStatus: household.rsvpStatus,
      guests,
      tableNumber: householdTargetTable(guests),
      dispersed: isDispersed(guests),
      allDeclined: household.rsvpStatus === "all_declined",
      seatCount: guests.filter((g) => g.rsvpStatus !== "declined").length,
    };
  });

  const orphans: OrphanUnit[] = response.orphans.map((guest) => ({
    kind: "orphan",
    guestId: guest.id,
    name: guest.name,
    rsvpStatus: guest.rsvpStatus,
    guest,
    tableNumber: guest.tableNumber,
    dispersed: false,
    allDeclined: guest.rsvpStatus === "declined",
    seatCount: guest.rsvpStatus === "declined" ? 0 : 1,
  }));

  return { households, orphans };
}

/**
 * Remplissage PHYSIQUE d'une table : nombre d'invités NON déclinés portant
 * ce `tableNumber` (les déclinés sont hors remplissage, D-C — la base reste
 * la source de vérité, l'UI ne déduit rien).
 */
export function tableOccupancy(guests: GuestDTO[], tableNumber: number): number {
  return guests.filter(
    (g) => g.tableNumber === tableNumber && g.rsvpStatus !== "declined"
  ).length;
}

/**
 * Le déplacement en cours DÉPASSERA-T-IL la capacité de la table cible ?
 * `additionalSeats` = places NON déclinées réellement ajoutées par le
 * déplacement (les membres déjà physiquement à la table cible ne comptent
 * pas deux fois — cf. SeatingManager). Le dépassement est TOLÉRÉ côté
 * serveur (décision 3d / A4) : cette fonction ne sert qu'à l'alerte UI
 * (AlertDialog D-D).
 */
export function willOverbook(
  table: TableDTO,
  guests: GuestDTO[],
  additionalSeats: number
): boolean {
  return tableOccupancy(guests, table.number) + additionalSeats > table.capacity;
}
