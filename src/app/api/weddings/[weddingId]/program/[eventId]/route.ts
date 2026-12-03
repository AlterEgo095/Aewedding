import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { apiErrorResponse, requireUser, toProgramEventDTO } from "@/lib/api-helpers";
import { assertCsrf } from "@/lib/csrf-guard";
import { assertWeddingWrite } from "@/lib/tenancy";
import { programEventUpdateSchema } from "@/lib/validators";

/**
 * PATCH  /api/weddings/[weddingId]/program/[eventId] — édition partielle
 *        (heure, titre, description). Garde : assertWeddingWrite.
 * DELETE /api/weddings/[weddingId]/program/[eventId] — suppression.
 *
 * L'événement est TOUJOURS résolu par le couple (weddingId, eventId) :
 * impossible de lire ou modifier un événement d'un autre tenant.
 */

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ weddingId: string; eventId: string }> }
) {
  try {
    assertCsrf(request);
    const { weddingId, eventId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const body: unknown = await request.json().catch(() => null);
    const parsed = programEventUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Données invalides." },
        { status: 400 }
      );
    }

    const event = await db.programEvent.findFirst({ where: { id: eventId, weddingId } });
    if (!event) {
      return NextResponse.json({ error: "Événement introuvable." }, { status: 404 });
    }

    const { time, title, description } = parsed.data;
    const updated = await db.programEvent.update({
      where: { id: eventId },
      data: {
        ...(time !== undefined ? { time } : {}),
        ...(title !== undefined ? { title } : {}),
        ...(description !== undefined
          ? { description: description?.trim() ? description.trim() : null }
          : {}),
      },
    });

    return NextResponse.json({ event: toProgramEventDTO(updated) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ weddingId: string; eventId: string }> }
) {
  try {
    assertCsrf(request);
    const { weddingId, eventId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const event = await db.programEvent.findFirst({ where: { id: eventId, weddingId } });
    if (!event) {
      return NextResponse.json({ error: "Événement introuvable." }, { status: 404 });
    }

    await db.programEvent.delete({ where: { id: eventId } });

    return NextResponse.json({ ok: true, id: eventId });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
