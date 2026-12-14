import { NextResponse } from "next/server";

import { apiErrorResponse, requireUser } from "@/lib/api-helpers";
import { reconcileHouseholdTables } from "@/lib/households";
import { assertCsrf } from "@/lib/csrf-guard";

/**
 * AE WEDDINGS — Réunification automatique des foyers dispersés
 * (Phase 7.5-5, décision D-B — « non silencieuse »)
 *
 * POST /api/weddings/[weddingId]/households/reconcile
 *
 * Wrapper FIN sur `reconcileHouseholdTables` (réutilisée — JAMAIS dupliquée) :
 * l'action lib porte la garde `assertWeddingWrite` (observer exclu), la
 * détection des foyers dispersés, la règle de table cible (A5 : primary
 * prioritaire, sinon table la plus fréquente) et la transaction unique.
 *
 * NB route : le segment STATIQUE `reconcile` est résolu AVANT le segment
 * dynamique `[householdId]` par Next — aucun foyer réel n'a d'id « reconcile »
 * (format cuid), donc aucune collision sémantique.
 *
 * L'UI appelle cette route AU MONTAGE du plan de table quand une dispersion
 * est détectée, puis re-fetch — le toast (« Famille X réunifiée ») rend
 * l'opération visible, jamais silencieuse (D-B).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    assertCsrf(request);
    const { weddingId } = await params;
    const user = await requireUser();

    const result = await reconcileHouseholdTables(user.id, weddingId);
    return NextResponse.json(result);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
