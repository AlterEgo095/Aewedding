import { NextResponse } from "next/server";

import { apiErrorResponse } from "@/lib/api-helpers";
import { rateLimit, clientKey } from "@/lib/rate-limit";
import { ApiError, findGuestInvitationBySlugAndName } from "@/lib/tenancy";
import { guestSearchSchema } from "@/lib/validators";
import type { GuestLookupResponse } from "@/lib/types";

/**
 * AE WEDDINGS — Phase 5 : findGuestByName (recherche publique d'invitation)
 *
 * POST /api/m/[slug]/invitation/search
 *      Body : { name: "clémence" } -> correspondances insensibles à la
 *      casse/accents parmi les invités du mariage publié.
 *
 * Réponse : { matches: [{ name, invitationUrl }] } — invitationUrl pointe
 * vers /m/{slug}/invitation/{token}. Le guestToken n'y est jamais isolé :
 * il n'existe que porté par l'URL d'invitation personnelle.
 *
 * Sécurité :
 *  · garde publié + non suspendu via tenancy (404 sinon, aucune fuite) ;
 *  · rate-limit STRICT par IP (la recherche est le seul oracle nom -> lien,
 *    elle est donc volontairement la plus contrainte du portail public) ;
 *  · longueur minimale 2 caractères (Zod) ;
 *  · payload limité : nom + URL uniquement.
 *
 * POST (et non GET) : les noms d'invités ne doivent pas finir dans les
 * logs d'accès ni l'historique de navigation.
 */

/** Tentatives par IP et par fenêtre — calibré pour un usage invité réel. */
const SEARCH_RATE_LIMIT = 6;
const SEARCH_WINDOW_MS = 60_000;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;

    // Endpoint public : protection anti-énumération par IP.
    if (!rateLimit(clientKey(request, "guest-search"), SEARCH_RATE_LIMIT, SEARCH_WINDOW_MS)) {
      throw new ApiError(
        429,
        "Trop de recherches. Patientez une minute avant de réessayer."
      );
    }

    const body: unknown = await request.json().catch(() => null);
    const parsed = guestSearchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Recherche invalide." },
        { status: 400 }
      );
    }

    const matches = await findGuestInvitationBySlugAndName(slug, parsed.data.name);

    const response: GuestLookupResponse = {
      matches: matches.map((match) => ({
        name: match.name,
        invitationUrl: `/m/${slug}/invitation/${match.guestToken}`,
      })),
    };
    return NextResponse.json(response);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
