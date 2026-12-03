import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { apiErrorResponse, requireUser, toGuestDTO } from "@/lib/api-helpers";
import { assertCsrf } from "@/lib/csrf-guard";
import { assertWeddingRead, assertWeddingWrite } from "@/lib/tenancy";
import { addGuestsSchema } from "@/lib/validators";

/**
 * GET  /api/weddings/[weddingId]/guests — liste des invités du tenant.
 * POST /api/weddings/[weddingId]/guests — ajout en masse (max 50).
 *
 * Garde multi-tenant : lecture via assertWeddingRead, écriture via
 * assertWeddingWrite. Chaque invité reçoit un guestToken unique (UUID)
 * qui servira au portail RSVP public sans compte (Phase 4).
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    const { weddingId } = await params;
    const user = await requireUser();
    await assertWeddingRead(user.id, weddingId);

    const guests = await db.guest.findMany({
      where: { weddingId },
      orderBy: { createdAt: "asc" },
    });
    return NextResponse.json({ guests: guests.map(toGuestDTO) });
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
    const parsed = addGuestsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Données invalides." },
        { status: 400 }
      );
    }

    await db.$transaction(
      parsed.data.guests.map((guest) =>
        db.guest.create({
          data: {
            weddingId,
            name: guest.name.trim().slice(0, 80),
            email: guest.email?.trim().toLowerCase() || null,
          },
        })
      )
    );

    // On renvoie la liste complète à jour pour simplifier l'UI.
    const guests = await db.guest.findMany({
      where: { weddingId },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json({ guests: guests.map(toGuestDTO) }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
