import { promises as fs } from "node:fs";
import path from "node:path";

import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { apiErrorResponse, requireUser, toMediaDTO } from "@/lib/api-helpers";
import { assertWeddingWrite } from "@/lib/tenancy";

/**
 * PATCH  /api/weddings/[weddingId]/media/[mediaId] — { action: "setCover" }
 *        Définit le média comme couverture du Hero (assertWeddingWrite).
 * DELETE /api/weddings/[weddingId]/media/[mediaId] — supprime le fichier disque
 *        + la ligne SQL. Si le média était la couverture, la FK ON DELETE
 *        SET NULL réinitialise weddings.cover_media_id automatiquement.
 *
 * Le média est TOUJOURS résolu par le couple (weddingId, mediaId) : impossible
 * de manipuler un média appartenant à un autre tenant.
 */

export async function PATCH(
  _request: Request,
  { params }: { params: Promise<{ weddingId: string; mediaId: string }> }
) {
  try {
    const { weddingId, mediaId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const media = await db.media.findFirst({ where: { id: mediaId, weddingId } });
    if (!media) {
      return NextResponse.json({ error: "Média introuvable." }, { status: 404 });
    }

    await db.wedding.update({
      where: { id: weddingId },
      data: { coverMediaId: mediaId },
    });

    return NextResponse.json({ media: toMediaDTO(media, true) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ weddingId: string; mediaId: string }> }
) {
  try {
    const { weddingId, mediaId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const media = await db.media.findFirst({ where: { id: mediaId, weddingId } });
    if (!media) {
      return NextResponse.json({ error: "Média introuvable." }, { status: 404 });
    }

    await db.media.delete({ where: { id: mediaId } });

    // Best effort : le fichier disque est retiré après la ligne SQL (la source
    // de vérité d'accès est la base). Le nom disque est dérivé de l'id —
    // chemin construit sans aucune entrée utilisateur.
    const filePath = path.join(
      process.cwd(),
      "uploads",
      weddingId,
      `${media.id}.webp`
    );
    await fs.rm(filePath, { force: true }).catch(() => undefined);

    return NextResponse.json({ ok: true, id: mediaId });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
