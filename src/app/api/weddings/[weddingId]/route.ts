import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/db";
import {
  apiErrorResponse,
  requireUser,
  toGuestDTO,
  toInvitationDTO,
  toWeddingDTO,
} from "@/lib/api-helpers";
import { assertWeddingRead, assertWeddingWrite } from "@/lib/tenancy";

/**
 * GET   /api/weddings/[weddingId] — snapshot complet du tenant
 *       (mariage + invités + invitations). Garde : assertWeddingRead.
 * PATCH /api/weddings/[weddingId] — métadonnées du mariage (nom, date,
 *       lieu). Garde : assertWeddingWrite (rôle observer refusé).
 */

const patchWeddingSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  location: z.string().trim().max(160).nullable().optional(),
});

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    const { weddingId } = await params;
    const user = await requireUser();
    await assertWeddingRead(user.id, weddingId);

    const [wedding, guests, invitations] = await Promise.all([
      db.wedding.findUnique({ where: { id: weddingId } }),
      db.guest.findMany({ where: { weddingId }, orderBy: { createdAt: "asc" } }),
      db.invitation.findMany({ where: { weddingId }, orderBy: { createdAt: "desc" } }),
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
    const { weddingId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const body: unknown = await request.json().catch(() => null);
    const parsed = patchWeddingSchema.safeParse(body);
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

    const { name, date, location } = parsed.data;
    const wedding = await db.wedding.update({
      where: { id: weddingId },
      data: {
        ...(name ? { name } : {}),
        ...(date !== undefined
          ? { date: date ? new Date(`${date}T12:00:00.000Z`) : null }
          : {}),
        ...(location !== undefined ? { location: location || null } : {}),
      },
    });

    return NextResponse.json({ wedding: toWeddingDTO(wedding) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
