import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { assertCsrf } from "@/lib/csrf-guard";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { apiErrorResponse, toAdminWeddingDTO } from "@/lib/api-helpers";
import { ApiError, requireSuperAdmin } from "@/lib/tenancy";
import { adminWeddingStatusSchema, zodFieldErrors } from "@/lib/validators";

/**
 * AE WEDDINGS — Back-office Super Admin : modération d'un tenant
 *
 * POST /api/admin/weddings/[weddingId]/status
 *   { action: "suspend" }    → suspended_at = now  (site public en 404,
 *                              accès gestionnaire conservé)
 *   { action: "reactivate" } → suspended_at = null (site public de nouveau
 *                              visible s'il est publié)
 * Garde : requireSuperAdmin (la suspension est réservée au Super Admin,
 * contrairement à la publication qui appartient au gestionnaire).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    assertCsrf(request);
    await requireSuperAdmin();

    if (!rateLimit(clientKey(request, "admin-status"), 20, 60_000)) {
      return NextResponse.json(
        { error: "Trop de requêtes. Réessayez dans une minute." },
        { status: 429 }
      );
    }

    const { weddingId } = await params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = adminWeddingStatusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Données invalides.",
          fieldErrors: zodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const exists = await db.wedding.findUnique({
      where: { id: weddingId },
      select: { id: true },
    });
    if (!exists) {
      return NextResponse.json({ error: "Mariage introuvable." }, { status: 404 });
    }

    const wedding = await db.wedding.update({
      where: { id: weddingId },
      data: { suspendedAt: parsed.data.action === "suspend" ? new Date() : null },
      include: {
        owner: { select: { id: true, email: true, name: true } },
        members: { where: { role: "owner" }, select: { userId: true } },
        _count: { select: { guests: true, media: true, program: true } },
      },
    });

    return NextResponse.json({ wedding: toAdminWeddingDTO(wedding) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
