/**
 * AE WEDDINGS — Métadonnées des statuts RSVP
 * Source unique pour le portail invité, le dashboard (toasts temps réel)
 * et les badges de statut.
 */

export type RsvpStatus = "pending" | "confirmed" | "declined" | "maybe";

export const RSVP_STATUS_META: Record<
  RsvpStatus,
  {
    label: string;
    /** Phrase pour les notifications temps réel ("Amélie a confirmé sa présence"). */
    phrase: string | null;
  }
> = {
  pending: { label: "En attente", phrase: null },
  confirmed: { label: "Présence confirmée", phrase: "a confirmé sa présence" },
  maybe: { label: "Peut-être", phrase: "hésite encore" },
  declined: { label: "Présence déclinée", phrase: "ne pourra pas venir" },
};
