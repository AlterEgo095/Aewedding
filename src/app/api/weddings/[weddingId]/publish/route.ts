import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { apiErrorResponse, requireUser, toWeddingDTO } from "@/lib/api-helpers";
import { assertCsrf } from "@/lib/csrf-guard";
import { assertWeddingWrite } from "@/lib/tenancy";
import { publishActionSchema } from "@/lib/validators";

/**
 * POST /api/weddings/[weddingId]/publish
 *
 * Bouton Publier / Dépublier de l'Espace Gestionnaire (matrice RLS :
 * "PUBLIER (status draft->published) -> owner | planner, ou super_admin" —
 * assertWeddingWrite couvre exactement ce périmètre via le bypass super_admin).
 *
 * La suspension Super Admin (suspendedAt) N'est PAS levée par une publication :
 * seul le Super Admin peut réactiver un site suspendu.
 */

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
    const parsed = publishActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Action invalide." },
        { status: 400 }
      );
    }

    const existing = await db.wedding.findUnique({ where: { id: weddingId } });
    if (!existing) {
      return NextResponse.json({ error: "Mariage introuvable." }, { status: 404 });
    }

    const { action } = parsed.data;
    const wedding = await db.wedding.update({
      where: { id: weddingId },
      data: { status: action === "publish" ? "published" : "draft" },
      include: { coverMedia: true },
    });

    return NextResponse.json({
      wedding: toWeddingDTO(wedding),
      publicUrl: `/m/${wedding.slug}`,
      published: action === "publish",
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
