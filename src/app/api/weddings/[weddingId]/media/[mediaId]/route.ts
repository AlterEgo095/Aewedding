import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { apiErrorResponse, requireUser, toMediaDTO } from "@/lib/api-helpers";
import { assertCsrf } from "@/lib/csrf-guard";
import { getStorageProvider } from "@/lib/storage";
import { assertWeddingWrite } from "@/lib/tenancy";

/**
 * PATCH  /api/weddings/[weddingId]/media/[mediaId] — { action: "setCover" }
 *        Définit le média comme couverture du Hero (assertWeddingWrite).
 * DELETE /api/weddings/[weddingId]/media/[mediaId] — supprime l'objet stocké
 *        (StorageProvider) + la ligne SQL. Si le média était la couverture,
 *        la FK ON DELETE SET NULL réinitialise weddings.cover_media_id
 *        automatiquement.
 *
 * Le média est TOUJOURS résolu par le couple (weddingId, mediaId) : impossible
 * de manipuler un média appartenant à un autre tenant.
 * CSRF : double-submit vérifié par le middleware ET ici (défense en
 * profondeur, Étape 4).
 */

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ weddingId: string; mediaId: string }> }
) {
  try {
    assertCsrf(request);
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
  request: Request,
  { params }: { params: Promise<{ weddingId: string; mediaId: string }> }
) {
  try {
    assertCsrf(request);
    const { weddingId, mediaId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const media = await db.media.findFirst({ where: { id: mediaId, weddingId } });
    if (!media) {
      return NextResponse.json({ error: "Média introuvable." }, { status: 404 });
    }

    await db.media.delete({ where: { id: mediaId } });

    // Best effort : l'objet stocké est retiré après la ligne SQL (la source
    // de vérité d'accès est la base). La clé est dérivée de l'id —
    // chemin construit sans aucune entrée utilisateur.
    await getStorageProvider()
      .delete(`${weddingId}/${media.id}.webp`)
      .catch(() => undefined);

    return NextResponse.json({ ok: true, id: mediaId });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
