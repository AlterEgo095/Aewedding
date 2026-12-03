import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { apiErrorResponse } from "@/lib/api-helpers";
import { ApiError, getGuestBySlugAndToken } from "@/lib/tenancy";
import { notifyGuestRoom, notifyWeddingRoom } from "@/lib/realtime-notify";
import { rateLimit, clientKey } from "@/lib/rate-limit";
import { rsvpUpdateSchema } from "@/lib/validators";
import type { PortalResponse, RealtimeRsvpEvent } from "@/lib/types";

/**
 * AE WEDDINGS — Phase 5 : RSVP public du portail invité (sans compte)
 *
 * GET  /api/m/[slug]/invitation/[token]/rsvp
 *      État courant du couple (mariage, invité) pour l'UI du portail.
 * POST /api/m/[slug]/invitation/[token]/rsvp
 *      Enregistre la réponse RSVP { rsvpStatus, dietaryReqs } et diffuse
 *      l'événement temps réel au salon du mariage (dashboard live).
 *
 * Garde d'accès (équivalent RLS) : le couple est résolu via
 * getGuestBySlugAndToken — le guestToken est vérifié ENSEMBLE avec le slug
 * du mariage, qui doit être publié ET non suspendu. Toute correspondance
 * infructueuse renvoie un 404 générique — aucune fuite d'existence, et un
 * mariage suspendu coupe instantanément le RSVP (modération effective).
 *
 * Confidentialité temps réel : le payload diffusé ne contient NI email,
 * NI guestToken, NI données d'autres invités. Le dashboard reçoit
 * l'événement via son salon `wedding:{id}` (fusion par identifiant), et
 * l'invité reçoit l'écho de sa propre réponse via son salon personnel
 * `guest:{token}` (synchronisation multi-onglets/appareils).
 */

type GuestRouteParams = { params: Promise<{ slug: string; token: string }> };

/**
 * Charge le couple (wedding publié par slug, guest par token appartenant
 * à CE mariage). Renomme local : null si le couple n'existe pas.
 */
async function loadPortalContext(slug: string, token: string) {
  const guest = await getGuestBySlugAndToken(slug, token);
  if (!guest) {
    throw new ApiError(404, "Invitation introuvable.");
  }
  return { wedding: guest.wedding, guest };
}

export async function GET(
  _request: Request,
  { params }: GuestRouteParams
) {
  try {
    const { slug, token } = await params;
    const { wedding, guest } = await loadPortalContext(slug, token);

    const body: PortalResponse = {
      wedding: {
        id: wedding.id,
        name: wedding.name,
        slug: wedding.slug,
        date: wedding.date ? wedding.date.toISOString() : null,
        location: wedding.location,
      },
      guest: {
        id: guest.id,
        name: guest.name,
        rsvpStatus: ["pending", "confirmed", "declined", "maybe"].includes(
          guest.rsvpStatus
        )
          ? (guest.rsvpStatus as PortalResponse["guest"]["rsvpStatus"])
          : "pending",
        dietaryReqs: guest.dietaryReqs,
      },
    };
    return NextResponse.json(body);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(
  request: Request,
  { params }: GuestRouteParams
) {
  try {
    const { slug, token } = await params;

    // Endpoint public : protection anti-abus par IP.
    if (!rateLimit(clientKey(request, "rsvp"), 12, 60_000)) {
      throw new ApiError(429, "Trop de tentatives. Patientez une minute.");
    }

    const body: unknown = await request.json().catch(() => null);
    const parsed = rsvpUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Données invalides." },
        { status: 400 }
      );
    }

    const { wedding, guest } = await loadPortalContext(slug, token);

    const updated = await db.guest.update({
      where: { id: guest.id },
      data: {
        rsvpStatus: parsed.data.rsvpStatus,
        dietaryReqs: parsed.data.dietaryReqs?.slice(0, 400) || null,
      },
    });

    // Temps réel : payload minimal (jamais d'email ni de token).
    const event: RealtimeRsvpEvent = {
      guest: {
        id: updated.id,
        name: updated.name,
        rsvpStatus: ["pending", "confirmed", "declined", "maybe"].includes(
          updated.rsvpStatus
        )
          ? (updated.rsvpStatus as RealtimeRsvpEvent["guest"]["rsvpStatus"])
          : "pending",
        dietaryReqs: updated.dietaryReqs,
      },
    };

    // Dashboard des organisateurs (salon du mariage).
    notifyWeddingRoom(wedding.id, "rsvp:update", event);
    // Écho personnel : autres onglets/appareils de CET invité uniquement.
    notifyGuestRoom(token, "rsvp:update", event);

    return NextResponse.json({
      guest: {
        id: updated.id,
        name: updated.name,
        rsvpStatus: updated.rsvpStatus,
        dietaryReqs: updated.dietaryReqs,
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
