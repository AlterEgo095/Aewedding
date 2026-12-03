import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { apiErrorResponse, requireUser, toGuestDTO } from "@/lib/api-helpers";
import { assertCsrf } from "@/lib/csrf-guard";
import { assertWeddingWrite, normalizeName } from "@/lib/tenancy";
import { importGuestsSchema } from "@/lib/validators";
import type { ImportGuestsResponse } from "@/lib/types";

/**
 * AE WEDDINGS — Import d'invités (Phase 7 — Organisation & Pilotage)
 *
 * POST /api/weddings/[weddingId]/guests/import
 *      Le parsing du fichier CSV est fait côté client (aperçu + détection de
 *      doublons) : le serveur reçoit du JSON déjà structuré et revalide TOUT
 *      via importGuestsSchema (jamais confiance au client).
 *
 * Robustesse :
 *  - déduplication défensive : un nom normalisé (accents/casse/espaces)
 *    déjà présent dans le tenant OU dupliqué dans le lot est ignoré ;
 *  - tableNumber vérifié contre les tables existantes du tenant — toute
 *    référence inconnue rejette l'import (400) plutôt que de placer
 *    silencieusement l'invité sur une table fantôme.
 *
 * Garde multi-tenant : assertWeddingWrite avant toute écriture.
 */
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
    const parsed = importGuestsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Données invalides." },
        { status: 400 }
      );
    }

    // Contrainte applicative : toutes les tables visées doivent exister.
    const [tables, existingGuests] = await Promise.all([
      db.weddingTable.findMany({ where: { weddingId }, select: { number: true } }),
      db.guest.findMany({ where: { weddingId }, select: { name: true } }),
    ]);
    const knownTableNumbers = new Set(tables.map((t) => t.number));

    for (const guest of parsed.data.guests) {
      if (
        guest.tableNumber !== undefined &&
        guest.tableNumber !== null &&
        !knownTableNumbers.has(guest.tableNumber)
      ) {
        return NextResponse.json(
          {
            error: `Import impossible : la table n° ${guest.tableNumber} n'existe pas dans le plan de table.`,
          },
          { status: 400 }
        );
      }
    }

    // Déduplication défensive (dans le lot + contre le tenant).
    const skipped: { name: string }[] = [];
    const seen = new Set<string>();
    for (const guest of existingGuests) {
      seen.add(normalizeName(guest.name));
    }

    const toCreate: {
      weddingId: string;
      name: string;
      email: string | null;
      tableNumber: number | null;
      dietaryReqs: string | null;
    }[] = [];

    for (const guest of parsed.data.guests) {
      const key = normalizeName(guest.name);
      if (seen.has(key)) {
        skipped.push({ name: guest.name });
        continue;
      }
      seen.add(key);
      toCreate.push({
        weddingId,
        name: guest.name.slice(0, 80),
        email: guest.email?.trim().toLowerCase() || null,
        tableNumber: guest.tableNumber ?? null,
        dietaryReqs: guest.dietaryReqs?.slice(0, 200) || null,
      });
    }

    await db.$transaction(
      toCreate.map((data) => db.guest.create({ data }))
    );

    const guests = await db.guest.findMany({
      where: { weddingId },
      orderBy: { createdAt: "asc" },
    });

    const payload: ImportGuestsResponse = {
      guests: guests.map(toGuestDTO),
      created: toCreate.length,
      skipped,
    };
    return NextResponse.json(payload, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
