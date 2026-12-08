import { NextResponse } from "next/server";

import { apiErrorResponse, requireUser } from "@/lib/api-helpers";
import { deleteHousehold } from "@/lib/households";
import { assertCsrf } from "@/lib/csrf-guard";
import { assertWeddingWrite } from "@/lib/tenancy";

/**
 * AE WEDDINGS — Foyer individuel (Phase 7.5-4a — dashboard par foyer)
 *
 * DELETE /api/weddings/[weddingId]/households/[householdId]
 *        Supprime le foyer ET tous ses membres en une transaction atomique
 *        (deleteHousehold) — le nombre de membres supprimés est renvoyé
 *        pour la confirmation UI. Garde : assertWeddingWrite (observer
 *        exclu). Le foyer est toujours résolu par (id, weddingId) : un id
 *        d'un autre mariage répond 404 (pas de fuite d'existence).
 *        CSRF : double-submit vérifié par le middleware ET ici (défense en
 *        profondeur, Étape 4).
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ weddingId: string; householdId: string }> }
) {
  try {
    assertCsrf(request);
    const { weddingId, householdId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const result = await deleteHousehold(user.id, weddingId, householdId);
    return NextResponse.json(result);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
