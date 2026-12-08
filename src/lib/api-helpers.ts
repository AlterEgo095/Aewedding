import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { getSessionUser, type PublicUser } from "@/lib/auth";
import { ApiError } from "@/lib/tenancy";
import { parseThemeConfig } from "@/lib/theme";
import type {
  AdminWeddingDTO,
  AiMessageDTO,
  GuestDTO,
  HouseholdDTO,
  HouseholdRsvpStatus,
  HouseholdsResponse,
  InvitationDTO,
  MediaDTO,
  ProgramEventDTO,
  TableDTO,
  WeddingDTO,
  WeddingSnapshot,
} from "@/lib/types";

/**
 * AE WEDDINGS — Utilitaires communs des route handlers
 *
 * - requireUser() : garde d'authentification (401 si session absente)
 * - apiError()    : mapping uniforme ApiError -> réponse JSON
 * - Sérialiseurs  : conversion Prisma -> DTO sûrs pour le client
 *   (aucun passwordHash, aucun token sensible exposé hors périmètre).
 */

/* ------------------------------------------------------------------ */
/* Garde + erreurs                                                     */
/* ------------------------------------------------------------------ */

/** Renvoie l'utilisateur de la session ou lève ApiError 401. */
export async function requireUser(): Promise<PublicUser> {
  const user = await getSessionUser();
  if (!user) {
    throw new ApiError(401, "Session expirée ou absente. Reconnectez-vous.");
  }
  return user;
}

/** Map une erreur (ApiError / zod / inconnue) en NextResponse JSON. */
export function apiErrorResponse(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("[api]", error);
  return NextResponse.json(
    { error: "Erreur serveur. Réessayez plus tard." },
    { status: 500 }
  );
}

/* ------------------------------------------------------------------ */
/* Sérialiseurs Prisma -> DTO                                          */
/* ------------------------------------------------------------------ */

type WeddingRecord = {
  id: string;
  name: string;
  slug: string;
  date: Date | null;
  location: string | null;
  venueName?: string | null;
  mapUrl?: string | null;
  whatsappContact?: string | null;
  status?: string;
  suspendedAt?: Date | null;
  coverMediaId?: string | null;
  /** Relation incluse optionnellement — permet de remplir coverMediaUrl. */
  coverMedia?: { url: string } | null;
  themeConfig: string | null;
  /** Notes du programme rédigées par l'IA (Phase 6). */
  programNotes?: string | null;
  createdAt: Date;
  updatedAt: Date;
  _count?: { guests?: number; invitations?: number };
};

export function toWeddingDTO(w: WeddingRecord): WeddingDTO {
  return {
    id: w.id,
    name: w.name,
    slug: w.slug,
    date: w.date ? w.date.toISOString() : null,
    location: w.location,
    venueName: w.venueName ?? null,
    mapUrl: w.mapUrl ?? null,
    whatsappContact: w.whatsappContact ?? null,
    status: (w.status as WeddingDTO["status"]) ?? "draft",
    suspendedAt:
      w.suspendedAt == null ? null : w.suspendedAt.toISOString(),
    coverMediaId: w.coverMediaId ?? null,
    coverMediaUrl: w.coverMedia?.url ?? null,
    themeConfig: parseThemeConfig(w.themeConfig),
    programNotes: w.programNotes ?? null,
    createdAt: w.createdAt.toISOString(),
    updatedAt: w.updatedAt.toISOString(),
    guestsCount: w._count?.guests,
    invitationsCount: w._count?.invitations,
  };
}

/**
 * Média -> DTO. `isCover` est calculé par l'appelant (id comparé au
 * coverMediaId du mariage) pour éviter une requête relationnelle inutile.
 */
export function toMediaDTO(
  m: {
    id: string;
    url: string;
    fileName: string;
    mimeType: string;
    fileSize: number | null;
    width: number | null;
    height: number | null;
    sortOrder: number;
    createdAt: Date;
  },
  isCover: boolean
): MediaDTO {
  return {
    id: m.id,
    url: m.url,
    fileName: m.fileName,
    mimeType: m.mimeType,
    fileSize: m.fileSize,
    width: m.width,
    height: m.height,
    sortOrder: m.sortOrder,
    isCover,
    createdAt: m.createdAt.toISOString(),
  };
}

export function toProgramEventDTO(e: {
  id: string;
  time: string;
  title: string;
  description: string | null;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}): ProgramEventDTO {
  return {
    id: e.id,
    time: e.time,
    title: e.title,
    description: e.description,
    sortOrder: e.sortOrder,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  };
}

/**
 * Invité -> DTO client. Les champs foyer (isPrimary / isChild / age,
 * Phase 7.5) sont STRICTEMENT ADDITIFS : remplis quand présents sur
 * l'enregistrement source (les lignes Prisma `Guest` les portent tous) ;
 * les appelants qui sérialisent des tranches réduites (portail, RT) ne
 * passent PAS par ce sérialiseur — zéro régression sur leurs payloads.
 */
export function toGuestDTO(g: {
  id: string;
  name: string;
  email: string | null;
  rsvpStatus: string;
  tableNumber: number | null;
  dietaryReqs: string | null;
  guestToken: string;
  emailSentAt: Date | null;
  createdAt: Date;
  isPrimary?: boolean;
  isChild?: boolean;
  age?: number | null;
}): GuestDTO {
  const status = ["pending", "confirmed", "declined", "maybe"].includes(g.rsvpStatus)
    ? (g.rsvpStatus as GuestDTO["rsvpStatus"])
    : "pending";
  return {
    id: g.id,
    name: g.name,
    email: g.email,
    rsvpStatus: status,
    tableNumber: g.tableNumber,
    dietaryReqs: g.dietaryReqs,
    guestToken: g.guestToken,
    emailSentAt: g.emailSentAt ? g.emailSentAt.toISOString() : null,
    createdAt: g.createdAt.toISOString(),
    ...(g.isPrimary !== undefined ? { isPrimary: g.isPrimary } : {}),
    ...(g.isChild !== undefined ? { isChild: g.isChild } : {}),
    ...(g.age !== undefined ? { age: g.age } : {}),
  };
}

export function toTableDTO(t: {
  id: string;
  number: number;
  label: string | null;
  capacity: number;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}): TableDTO {
  return {
    id: t.id,
    number: t.number,
    label: t.label,
    capacity: t.capacity,
    sortOrder: t.sortOrder,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Phase 7.5 — Foyers (Households)                                     */
/* ------------------------------------------------------------------ */

/**
 * Calcule le statut RSVP agrégé d'un foyer à partir des statuts bruts de ses
 * membres (invariant Phase 7.5 : JAMAIS stocké en base, la source de vérité
 * reste Guest.rsvpStatus — « maybe » est traité comme une absence de réponse).
 *  · tous confirmés                     → all_confirmed
 *  · tous déclinés                      → all_declined
 *  · aucun confirmé (pending / maybe)   → none_confirmed
 *  · mélange avec au moins 1 confirmé   → partial
 * Un foyer vide est traité comme none_confirmed (aucune confirmation).
 */
export function computeHouseholdRsvpStatus(
  statuses: GuestDTO["rsvpStatus"][]
): HouseholdRsvpStatus {
  const total = statuses.length;
  if (total === 0) return "none_confirmed";
  const confirmed = statuses.filter((s) => s === "confirmed").length;
  const declined = statuses.filter((s) => s === "declined").length;
  if (confirmed === total) return "all_confirmed";
  if (declined === total) return "all_declined";
  if (confirmed === 0) return "none_confirmed";
  return "partial";
}

/**
 * Foyer (avec ses invités inclus via Prisma) -> DTO client.
 * Les invités conservent l'ordre fourni par la requête (createdAt asc :
 * le membre principal `isPrimary` est créé en premier). Le statut RSVP
 * agrégé est recalculé à chaque sérialisation — jamais persisté.
 */
export function toHouseholdDTO(h: {
  id: string;
  name: string;
  email: string | null;
  createdAt: Date;
  guests?: {
    id: string;
    name: string;
    email: string | null;
    rsvpStatus: string;
    tableNumber: number | null;
    dietaryReqs: string | null;
    guestToken: string;
    emailSentAt: Date | null;
    createdAt: Date;
    isPrimary?: boolean;
    isChild?: boolean;
    age?: number | null;
  }[];
}): HouseholdDTO {
  const guests = (h.guests ?? []).map(toGuestDTO);
  return {
    id: h.id,
    name: h.name,
    email: h.email,
    guests,
    rsvpStatus: computeHouseholdRsvpStatus(
      guests.map((g) => g.rsvpStatus)
    ),
    createdAt: h.createdAt.toISOString(),
  };
}

export function toInvitationDTO(i: {
  id: string;
  title: string;
  htmlContent: string;
  designMeta: string | null;
  isPrimary: boolean;
  createdAt: Date;
  updatedAt: Date;
}): InvitationDTO {
  return {
    id: i.id,
    title: i.title,
    htmlContent: i.htmlContent,
    designMeta: i.designMeta,
    isPrimary: i.isPrimary,
    createdAt: i.createdAt.toISOString(),
    updatedAt: i.updatedAt.toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Phase 7.5-4a — Lecture bulk des foyers (dashboard par foyer)         */
/* ------------------------------------------------------------------ */

/**
 * Charge TOUS les foyers d'un mariage + les invités non regroupés en
 * EXACTEMENT 2 requêtes plates (zéro N+1 — règle Phase 7.5-4a) :
 *  1. household.findMany + include guests  (les membres arrivent triés :
 *     isPrimary desc = contact d'abord, puis chronologique) ;
 *  2. guest.findMany { householdId: null } (orphelins — conservés, jamais
 *     perdus : cf. décision D6, la réassignation hors périmètre 4a).
 *
 * Le statut RSVP agrégé de chaque foyer est calculé EN JS via
 * toHouseholdDTO → computeHouseholdRsvpStatus (invariant : jamais stocké).
 * Testable sans mock d'auth (l'identité est vérifiée par l'appelant :
 * la route handler enchaîne requireUser() puis assertWeddingRead).
 */
export async function loadHouseholdsWithRsvp(
  weddingId: string
): Promise<HouseholdsResponse> {
  const [households, orphans] = await Promise.all([
    db.household.findMany({
      where: { weddingId },
      include: {
        guests: {
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        },
      },
      orderBy: { name: "asc" },
    }),
    db.guest.findMany({
      where: { weddingId, householdId: null },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  return {
    households: households.map(toHouseholdDTO),
    orphans: orphans.map(toGuestDTO),
  };
}

export function toAiMessageDTO(m: {
  id: string;
  role: string;
  content: string;
  toolName: string | null;
  createdAt: Date;
}): AiMessageDTO {
  const role = ["user", "assistant", "tool"].includes(m.role)
    ? (m.role as AiMessageDTO["role"])
    : "assistant";
  return {
    id: m.id,
    role,
    content: m.content,
    toolName: m.toolName,
    createdAt: m.createdAt.toISOString(),
  };
}

/**
 * Charge le snapshot complet d'un tenant (mariage + invités + invitations).
 * Utilisé par le Studio IA : page serveur (état initial) et route /api/chat
 * (snapshots avant / après exécution des outils).
 */
export async function loadWeddingSnapshot(
  weddingId: string
): Promise<WeddingSnapshot | null> {
  const [wedding, guests, invitations] = await Promise.all([
    db.wedding.findUnique({ where: { id: weddingId } }),
    db.guest.findMany({ where: { weddingId }, orderBy: { createdAt: "asc" } }),
    db.invitation.findMany({ where: { weddingId }, orderBy: { createdAt: "desc" } }),
  ]);
  if (!wedding) return null;
  return {
    wedding: toWeddingDTO(wedding),
    guests: guests.map(toGuestDTO),
    invitations: invitations.map(toInvitationDTO),
  };
}

/**
 * Sérialiseur back-office : enrichit le DTO standard avec le cycle de vie
 * (statut, suspension) et l'état de la délégation du gestionnaire.
 * `members` porte les memberships filtrées role="owner" — il permet de
 * distinguer un gestionnaire actif d'un gestionnaire révoqué.
 */
export function toAdminWeddingDTO(
  w: {
    id: string;
    name: string;
    slug: string;
    date: Date | null;
    location: string | null;
    status: string;
    suspendedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    owner?: { id: string; email: string; name: string | null } | null;
    /** Memberships filtrées sur role="owner" (délégation active ?). */
    members?: { userId: string }[];
    _count?: { guests?: number; media?: number; program?: number };
  }
): AdminWeddingDTO {
  const managerActive = Boolean(
    w.owner && w.members?.some((m) => m.userId === w.owner!.id)
  );
  return {
    id: w.id,
    name: w.name,
    slug: w.slug,
    date: w.date ? w.date.toISOString() : null,
    location: w.location,
    status: w.status,
    suspendedAt: w.suspendedAt ? w.suspendedAt.toISOString() : null,
    createdAt: w.createdAt.toISOString(),
    updatedAt: w.updatedAt.toISOString(),
    manager: w.owner
      ? { id: w.owner.id, email: w.owner.email, name: w.owner.name }
      : null,
    managerActive,
    guestsCount: w._count?.guests,
    mediaCount: w._count?.media,
    programCount: w._count?.program,
  };
}
