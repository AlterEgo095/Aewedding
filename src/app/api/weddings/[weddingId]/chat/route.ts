import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { apiErrorResponse, requireUser, toAiMessageDTO } from "@/lib/api-helpers";
import { assertWeddingRead } from "@/lib/tenancy";

/**
 * AE WEDDINGS — Historique de conversation de l'agent IA.
 *
 * GET /api/weddings/[weddingId]/chat → 200 derniers messages du tenant.
 *
 * Le POST de conversation a migré vers POST /api/chat (Phase 6 : streaming
 * SSE token par token). Cette route conserve la lecture d'historique,
 * protégée par le garde multi-tenant (observer inclus, bypass super_admin).
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    const { weddingId } = await params;
    const user = await requireUser();
    await assertWeddingRead(user.id, weddingId);

    const messages = await db.aiMessage.findMany({
      where: { weddingId },
      orderBy: { createdAt: "asc" },
      take: 200,
    });
    return NextResponse.json({ messages: messages.map(toAiMessageDTO) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
