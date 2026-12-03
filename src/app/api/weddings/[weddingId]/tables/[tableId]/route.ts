import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { apiErrorResponse, requireUser, toTableDTO } from "@/lib/api-helpers";
import { assertCsrf } from "@/lib/csrf-guard";
import { assertWeddingWrite } from "@/lib/tenancy";
import { updateTableSchema } from "@/lib/validators";
import type { TableDTO } from "@/lib/types";

/**
 * AE WEDDINGS — Table de réception individuelle (Phase 7)
 *
 * PATCH  /api/weddings/[weddingId]/tables/[tableId]
 *        Édition : numéro (unicité vérifiée dans le tenant, hors soi-même),
 *        libellé, capacité.
 * DELETE /api/weddings/[weddingId]/tables/[tableId]
 *        Suppression en transaction : les invités de CETTE table sont
 *        d'abord libérés (tableNumber → null), puis la table est supprimée.
 *        Les invités des autres tables ne sont jamais touchés.
 *
 * Garde multi-tenant : la table est toujours résolue par (id, weddingId) —
 * un id d'un autre mariage répond 404 (pas de fuite d'existence).
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ weddingId: string; tableId: string }> }
) {
  try {
    assertCsrf(request);
    const { weddingId, tableId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const body: unknown = await request.json().catch(() => null);
    const parsed = updateTableSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Données invalides." },
        { status: 400 }
      );
    }

    const table = await db.weddingTable.findFirst({
      where: { id: tableId, weddingId },
    });
    if (!table) {
      return NextResponse.json(
        { error: "Table introuvable." },
        { status: 404 }
      );
    }

    // Unicité du numéro dans le tenant (hors la table courante).
    if (
      parsed.data.number !== undefined &&
      parsed.data.number !== table.number
    ) {
      const clash = await db.weddingTable.findFirst({
        where: { weddingId, number: parsed.data.number },
        select: { id: true },
      });
      if (clash) {
        return NextResponse.json(
          {
            error: `La table n° ${parsed.data.number} existe déjà dans ce mariage.`,
          },
          { status: 400 }
        );
      }
    }

    await db.weddingTable.update({
      where: { id: table.id },
      data: {
        ...(parsed.data.number !== undefined
          ? { number: parsed.data.number, sortOrder: parsed.data.number }
          : {}),
        ...(parsed.data.label !== undefined
          ? { label: parsed.data.label?.slice(0, 60) || null }
          : {}),
        ...(parsed.data.capacity !== undefined
          ? { capacity: parsed.data.capacity }
          : {}),
      },
    });

    const tables = await db.weddingTable.findMany({
      where: { weddingId },
      orderBy: [{ number: "asc" }],
    });
    const dtos: TableDTO[] = tables.map(toTableDTO);
    return NextResponse.json({ tables: dtos });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ weddingId: string; tableId: string }> }
) {
  try {
    assertCsrf(request);
    const { weddingId, tableId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const table = await db.weddingTable.findFirst({
      where: { id: tableId, weddingId },
    });
    if (!table) {
      return NextResponse.json(
        { error: "Table introuvable." },
        { status: 404 }
      );
    }

    // Transaction : libérer les invités de CETTE table, puis supprimer.
    await db.$transaction([
      db.guest.updateMany({
        where: { weddingId, tableNumber: table.number },
        data: { tableNumber: null },
      }),
      db.weddingTable.delete({ where: { id: table.id } }),
    ]);

    const tables = await db.weddingTable.findMany({
      where: { weddingId },
      orderBy: [{ number: "asc" }],
    });
    const dtos: TableDTO[] = tables.map(toTableDTO);
    return NextResponse.json({ tables: dtos });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
