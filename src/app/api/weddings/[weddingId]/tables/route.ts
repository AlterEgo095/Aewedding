import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import {
  apiErrorResponse,
  requireUser,
  toTableDTO,
} from "@/lib/api-helpers";
import { assertCsrf } from "@/lib/csrf-guard";
import { assertWeddingRead, assertWeddingWrite } from "@/lib/tenancy";
import { createTableSchema } from "@/lib/validators";
import type { TableDTO } from "@/lib/types";

/**
 * AE WEDDINGS — Plan de table (Phase 7 — Organisation & Pilotage)
 *
 * GET  /api/weddings/[weddingId]/tables — tables du tenant (tri par numéro).
 * POST /api/weddings/[weddingId]/tables — création (numéro auto = max+1 si
 *       omis ; unicité (weddingId, number) garantie applicativement).
 *
 * Les routes renvoient la liste COMPLÈTE à jour pour synchroniser l'UI sans
 * nouvelle requête. Garde : assertWeddingRead / assertWeddingWrite.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    const { weddingId } = await params;
    const user = await requireUser();
    await assertWeddingRead(user.id, weddingId);

    const tables = await db.weddingTable.findMany({
      where: { weddingId },
      orderBy: [{ number: "asc" }],
    });
    return NextResponse.json({ tables: tables.map(toTableDTO) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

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
    const parsed = createTableSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Données invalides." },
        { status: 400 }
      );
    }

    // Numéro automatique si omis : max+1 dans le tenant.
    let number = parsed.data.number;
    if (number === undefined) {
      const last = await db.weddingTable.findFirst({
        where: { weddingId },
        orderBy: { number: "desc" },
        select: { number: true },
      });
      number = (last?.number ?? 0) + 1;
    } else {
      const clash = await db.weddingTable.findFirst({
        where: { weddingId, number },
        select: { id: true },
      });
      if (clash) {
        return NextResponse.json(
          { error: `La table n° ${number} existe déjà dans ce mariage.` },
          { status: 400 }
        );
      }
    }

    await db.weddingTable.create({
      data: {
        weddingId,
        number,
        label: parsed.data.label?.slice(0, 60) || null,
        capacity: parsed.data.capacity ?? 8,
        sortOrder: number,
      },
    });

    const tables = await db.weddingTable.findMany({
      where: { weddingId },
      orderBy: [{ number: "asc" }],
    });
    const dtos: TableDTO[] = tables.map(toTableDTO);
    return NextResponse.json({ tables: dtos }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
