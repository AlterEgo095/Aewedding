import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { apiErrorResponse, requireUser, toGuestDTO } from "@/lib/api-helpers";
import { assertCsrf } from "@/lib/csrf-guard";
import { assertWeddingWrite } from "@/lib/tenancy";
import { guestUpdateSchema } from "@/lib/validators";

/**
 * AE WEDDINGS — Invité individuel (Phase 7 — Organisation & Pilotage)
 *
 * PATCH  /api/weddings/[weddingId]/guests/[guestId]
 *        Édition d'un invité : identité (nom, email), RSVP forcé,
 *        plan de table (tableNumber) et régime alimentaire.
 *        tableNumber est vérifié contre les tables EXISTANTES du tenant
 *        (contrainte applicative — pas de FK avec Guest.tableNumber).
 * DELETE /api/weddings/[weddingId]/guests/[guestId]
 *        Suppression d'un invité (RSVP et lien personnel caduquent).
 *
 * Garde multi-tenant : l'invité est toujours résolu par (id, weddingId) —
 * un id d'un autre mariage répond 404, jamais 403 (pas de fuite d'existence).
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ weddingId: string; guestId: string }> }
) {
  try {
    assertCsrf(request);
    const { weddingId, guestId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const body: unknown = await request.json().catch(() => null);
    const parsed = guestUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Données invalides." },
        { status: 400 }
      );
    }

    const guest = await db.guest.findFirst({
      where: { id: guestId, weddingId },
    });
    if (!guest) {
      return NextResponse.json({ error: "Invité introuvable." }, { status: 404 });
    }

    // Contrainte applicative : la table visée doit exister dans CE mariage.
    if (
      parsed.data.tableNumber !== undefined &&
      parsed.data.tableNumber !== null
    ) {
      const table = await db.weddingTable.findFirst({
        where: { weddingId, number: parsed.data.tableNumber },
      });
      if (!table) {
        return NextResponse.json(
          {
            error: `La table n° ${parsed.data.tableNumber} n'existe pas dans le plan de table.`,
          },
          { status: 400 }
        );
      }
    }

    const updated = await db.guest.update({
      where: { id: guest.id },
      data: {
        ...(parsed.data.name !== undefined
          ? { name: parsed.data.name.slice(0, 80) }
          : {}),
        ...(parsed.data.email !== undefined
          ? { email: parsed.data.email?.trim().toLowerCase() || null }
          : {}),
        ...(parsed.data.rsvpStatus !== undefined
          ? { rsvpStatus: parsed.data.rsvpStatus }
          : {}),
        ...(parsed.data.tableNumber !== undefined
          ? { tableNumber: parsed.data.tableNumber }
          : {}),
        ...(parsed.data.dietaryReqs !== undefined
          ? { dietaryReqs: parsed.data.dietaryReqs?.slice(0, 400) || null }
          : {}),
      },
    });

    return NextResponse.json({ guest: toGuestDTO(updated) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ weddingId: string; guestId: string }> }
) {
  try {
    assertCsrf(request);
    const { weddingId, guestId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const guest = await db.guest.findFirst({
      where: { id: guestId, weddingId },
    });
    if (!guest) {
      return NextResponse.json({ error: "Invité introuvable." }, { status: 404 });
    }

    await db.guest.delete({ where: { id: guest.id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
