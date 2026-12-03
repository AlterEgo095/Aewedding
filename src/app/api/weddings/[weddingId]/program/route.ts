import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { apiErrorResponse, requireUser, toProgramEventDTO } from "@/lib/api-helpers";
import { assertCsrf } from "@/lib/csrf-guard";
import { assertWeddingRead, assertWeddingWrite } from "@/lib/tenancy";
import { programEventSchema } from "@/lib/validators";

/**
 * GET  /api/weddings/[weddingId]/program — timeline triée (assertWeddingRead)
 * POST /api/weddings/[weddingId]/program — nouvel événement (assertWeddingWrite)
 *
 * La timeline publique trie sur le champ time ("HH:mm") : il n'y a donc pas
 * de réordonnancement manuel — l'heure EST l'ordre d'affichage.
 */

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    const { weddingId } = await params;
    const user = await requireUser();
    await assertWeddingRead(user.id, weddingId);

    const program = await db.programEvent.findMany({
      where: { weddingId },
      orderBy: [{ time: "asc" }, { sortOrder: "asc" }],
    });

    return NextResponse.json({ program: program.map(toProgramEventDTO) });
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
    const parsed = programEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Données invalides." },
        { status: 400 }
      );
    }

    const existing = await db.wedding.findUnique({
      where: { id: weddingId },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Mariage introuvable." }, { status: 404 });
    }

    const { time, title, description } = parsed.data;
    const maxSort = await db.programEvent
      .aggregate({ where: { weddingId }, _max: { sortOrder: true } })
      .then((agg) => agg._max.sortOrder ?? -1);

    const event = await db.programEvent.create({
      data: {
        weddingId,
        time,
        title,
        description: description?.trim() ? description.trim() : null,
        sortOrder: maxSort + 1,
      },
    });

    return NextResponse.json({ event: toProgramEventDTO(event) }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
