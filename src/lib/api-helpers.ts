import { NextResponse } from "next/server";

import { getSessionUser, type PublicUser } from "@/lib/auth";
import { ApiError } from "@/lib/tenancy";
import { parseThemeConfig } from "@/lib/theme";
import type {
  AdminWeddingDTO,
  AiMessageDTO,
  GuestDTO,
  InvitationDTO,
  WeddingDTO,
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
  themeConfig: string | null;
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
    themeConfig: parseThemeConfig(w.themeConfig),
    createdAt: w.createdAt.toISOString(),
    updatedAt: w.updatedAt.toISOString(),
    guestsCount: w._count?.guests,
    invitationsCount: w._count?.invitations,
  };
}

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
