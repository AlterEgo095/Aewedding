import { NextResponse } from "next/server";

import { apiErrorResponse, requireUser } from "@/lib/api-helpers";
import { addGuestToHousehold } from "@/lib/households";
import { assertCsrf } from "@/lib/csrf-guard";
import { assertWeddingWrite } from "@/lib/tenancy";
import { guestAddSchema } from "@/lib/validators";

/**
 * AE WEDDINGS — Invité d'un foyer (Phase 7.5-4a — dashboard par foyer)
 *
 * POST /api/weddings/[weddingId]/households/[householdId]/guests
 *       Ajoute UN invité au foyer (addGuestToHousehold — isPrimary forcé à
 *       false, guestToken généré par le défaut Prisma). Garde :
 *       assertWeddingWrite (observer exclu). L'UI re-fetch la lecture bulk
 *       après mutation (décision D9). CSRF : double-submit vérifié par le
 *       middleware ET ici (défense en profondeur, Étape 4).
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
    const parsed = guestAddSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Données invalides." },
        { status: 400 }
      );
    }

    const guest = await addGuestToHousehold(
      user.id,
      weddingId,
      householdId,
      parsed.data
    );
    return NextResponse.json({ guest }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
