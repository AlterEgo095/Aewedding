import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import {
  apiErrorResponse,
  requireUser,
  toGuestDTO,
  toInvitationDTO,
  toMediaDTO,
  toProgramEventDTO,
  toWeddingDTO,
} from "@/lib/api-helpers";
import { assertWeddingRead, assertWeddingWrite } from "@/lib/tenancy";
import { assertCsrf } from "@/lib/csrf-guard";
import { updateWeddingSettingsSchema } from "@/lib/validators";

/**
 * GET   /api/weddings/[weddingId] — état complet de l'Espace Gestionnaire :
 *       mariage + invités + invitations + média + programme.
 *       Garde : assertWeddingRead.
 * PATCH /api/weddings/[weddingId] — paramètres du mariage (nom, date, lieu,
 *       salle, carte, WhatsApp). Garde : assertWeddingWrite (observer refusé).
 */

/** Chaîne vide -> null (champ effacé), sinon valeur trimsée. */
function emptyToNull(value: string | null): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed ? trimmed : null;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    const { weddingId } = await params;
    const user = await requireUser();
    await assertWeddingRead(user.id, weddingId);

    const [wedding, guests, invitations, media, program] = await Promise.all([
      db.wedding.findUnique({ where: { id: weddingId }, include: { coverMedia: true } }),
      db.guest.findMany({ where: { weddingId }, orderBy: { createdAt: "asc" } }),
      db.invitation.findMany({ where: { weddingId }, orderBy: { createdAt: "desc" } }),
      db.media.findMany({
        where: { weddingId },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      }),
      db.programEvent.findMany({
        where: { weddingId },
        orderBy: [{ time: "asc" }, { sortOrder: "asc" }],
      }),
    ]);

    if (!wedding) {
      return NextResponse.json({ error: "Mariage introuvable." }, { status: 404 });
    }

    return NextResponse.json({
      snapshot: {
        wedding: toWeddingDTO(wedding),
        guests: guests.map(toGuestDTO),
        invitations: invitations.map(toInvitationDTO),
      },
      media: media.map((m) => toMediaDTO(m, m.id === wedding.coverMediaId)),
      program: program.map(toProgramEventDTO),
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    assertCsrf(request);
    const { weddingId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const body: unknown = await request.json().catch(() => null);
    // Normalisation préalable : les chaînes vides signifient "champ effacé".
    const normalized: Record<string, unknown> | null =
      body && typeof body === "object"
        ? Object.fromEntries(
            Object.entries(body as Record<string, unknown>).map(([key, value]) => [
              key,
              typeof value === "string" && value.trim() === "" ? null : value,
            ])
          )
        : null;
    const parsed = updateWeddingSettingsSchema.safeParse(normalized);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Données invalides." },
        { status: 400 }
      );
    }

    const existing = await db.wedding.findUnique({ where: { id: weddingId } });
    if (!existing) {
      return NextResponse.json({ error: "Mariage introuvable." }, { status: 404 });
    }

    const { name, date, venueName, location, mapUrl, whatsappContact } = parsed.data;
    const wedding = await db.wedding.update({
      where: { id: weddingId },
      data: {
        name,
        date: date ? new Date(`${date}T12:00:00.000Z`) : null,
        venueName: emptyToNull(venueName),
        location: emptyToNull(location),
        mapUrl: emptyToNull(mapUrl),
        whatsappContact: whatsappContact ? emptyToNull(whatsappContact) : null,
      },
      include: { coverMedia: true },
    });

    return NextResponse.json({ wedding: toWeddingDTO(wedding) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
