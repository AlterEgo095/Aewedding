import { NextResponse } from "next/server";

import {
  apiErrorResponse,
  loadHouseholdsWithRsvp,
  requireUser,
} from "@/lib/api-helpers";
import { createHouseholdWithGuests } from "@/lib/households";
import { assertCsrf } from "@/lib/csrf-guard";
import { assertWeddingRead, assertWeddingWrite } from "@/lib/tenancy";
import { householdCreateSchema } from "@/lib/validators";

/**
 * AE WEDDINGS — Foyers du mariage (Phase 7.5-4a — dashboard par foyer)
 *
 * GET  /api/weddings/[weddingId]/households
 *      Lecture bulk en 2 requêtes plates (zéro N+1) : `{ households,
 *      orphans }` — le RSVP agrégé de chaque foyer est calculé à la volée
 *      (loadHouseholdsWithRsvp). Garde : assertWeddingRead (observer OK).
 * POST /api/weddings/[weddingId]/households
 *      Création d'un foyer + ses membres (createHouseholdWithGuests).
 *      Garde : assertWeddingWrite (observer exclu). L'UI re-fetch la
 *      lecture bulk après chaque mutation (décision D9 — pas d'optimistic).
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    const { weddingId } = await params;
    const user = await requireUser();
    await assertWeddingRead(user.id, weddingId);

    const data = await loadHouseholdsWithRsvp(weddingId);
    return NextResponse.json(data);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    assertCsrf(request);
    const { weddingId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const body: unknown = await request.json().catch(() => null);
    const parsed = householdCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Données invalides." },
        { status: 400 }
      );
    }

    const household = await createHouseholdWithGuests(
      user.id,
      weddingId,
      parsed.data
    );
    return NextResponse.json({ household }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
