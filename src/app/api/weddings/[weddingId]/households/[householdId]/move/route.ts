import { NextResponse } from "next/server";

import { apiErrorResponse, requireUser } from "@/lib/api-helpers";
import { moveHouseholdToTable } from "@/lib/households";
import { assertCsrf } from "@/lib/csrf-guard";
import { assertWeddingWrite } from "@/lib/tenancy";

/**
 * AE WEDDINGS — Déplacement d'un foyer ENTIER (Phase 7.5-5 — plan de table
 * par foyers, blocs insécables)
 *
 * POST /api/weddings/[weddingId]/households/[householdId]/move
 *        { tableNumber: number | null }  —  null = libérer tout le foyer.
 *
 * Wrapper FIN sur `moveHouseholdToTable` (3d, réutilisée — JAMAIS dupliquée) :
 * l'action lib porte la validation Zod (UN SEUL safeParse sur
 * `householdMoveSchema` avec `householdId` fusionné depuis l'URL), la garde
 * `assertWeddingWrite`, le 404 uniforme et la transaction atomique
 * (updateMany sur {householdId, weddingId} + existence de la table DANS la
 * transaction).
 *
 * Le SURBOOKING est VOLONTAIREMENT toléré côté serveur (décision 3d, rappel
 * Étape 5 / A4) : c'est l'UI qui alerte avant validation (AlertDialog D-D) —
 * la route assigne quand même, la base reste source de vérité.
 *
 * CSRF : double-submit vérifié ici (défense en profondeur, cookie = header).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ weddingId: string; householdId: string }> }
) {
  try {
    assertCsrf(request);
    const { weddingId, householdId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const body: unknown = await request.json().catch(() => null);
    const tableNumber = (body as { tableNumber?: unknown } | null)?.tableNumber;

    const result = await moveHouseholdToTable(
      user.id,
      weddingId,
      householdId,
      // undefined (champ absent) → 400 par le safeParse unique de l'action
      // (householdMoveSchema exige tableNumber : number | null explicite).
      typeof tableNumber === "number" || tableNumber === null
        ? (tableNumber as number | null)
        : undefined
    );
    return NextResponse.json(result);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
