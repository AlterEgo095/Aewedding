import { promises as fs } from "node:fs";
import path from "node:path";

import { NextResponse } from "next/server";
import sharp, { type OutputInfo } from "sharp";

import { db } from "@/lib/db";
import { apiErrorResponse, requireUser, toMediaDTO } from "@/lib/api-helpers";
import { assertWeddingRead, assertWeddingWrite } from "@/lib/tenancy";

/**
 * GET  /api/weddings/[weddingId]/media — liste de la galerie (assertWeddingRead)
 * POST /api/weddings/[weddingId]/media — upload d'une image (assertWeddingWrite)
 *
 * Pipeline d'upload (conforme aux exigences de performance du site public) :
 *  1. Validation MIME (jpeg/png/webp/avif/gif) + taille max 8 Mo.
 *  2. Conversion systématique en WebP via sharp : rotation EXIF corrigée,
 *     redimensionnement borné à 1920 px (le plus grand côté), qualité 82.
 *  3. Stockage disque hors de public/ : uploads/{weddingId}/{uuid}.webp —
 *     le fichier n'est JAMAIS servi en statique, toujours via /api/media/{id}
 *     qui applique la politique de visibilité (publié OU membre du tenant).
 *  4. La première image uploadée devient automatiquement la couverture.
 */

const MAX_FILE_SIZE = 8 * 1024 * 1024; // 8 Mo
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);
const MAX_DIMENSION = 1920;

/** Dossier racine des fichiers média (hors public/, servi par route API). */
function uploadsDir(weddingId: string): string {
  return path.join(process.cwd(), "uploads", weddingId);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    const { weddingId } = await params;
    const user = await requireUser();
    await assertWeddingRead(user.id, weddingId);

    const [wedding, media] = await Promise.all([
      db.wedding.findUnique({
        where: { id: weddingId },
        select: { coverMediaId: true },
      }),
      db.media.findMany({
        where: { weddingId },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      }),
    ]);
    if (!wedding) {
      return NextResponse.json({ error: "Mariage introuvable." }, { status: 404 });
    }

    return NextResponse.json({
      media: media.map((m) => toMediaDTO(m, m.id === wedding.coverMediaId)),
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    const { weddingId } = await params;
    const user = await requireUser();
    await assertWeddingWrite(user.id, weddingId);

    const formData = await request.formData().catch(() => null);
    const file = formData?.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Aucun fichier reçu. Joignez une image." },
        { status: 400 }
      );
    }
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: "Format non supporté. Formats acceptés : JPEG, PNG, WebP, AVIF, GIF." },
        { status: 415 }
      );
    }
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: "Image trop lourde (max 8 Mo)." },
        { status: 413 }
      );
    }

    // Conversion WebP + extraction des dimensions (grille Masonry, LCP).
    let processed: { data: Buffer; info: OutputInfo };
    try {
      processed = await sharp(Buffer.from(await file.arrayBuffer()))
        .rotate() // applique l'orientation EXIF
        .resize(MAX_DIMENSION, MAX_DIMENSION, {
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true });
    } catch {
      return NextResponse.json(
        { error: "Fichier image illisible ou corrompu." },
        { status: 400 }
      );
    }

    const existing = await db.wedding.findUnique({
      where: { id: weddingId },
      select: { id: true, coverMediaId: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Mariage introuvable." }, { status: 404 });
    }

    // Identifiant généré AVANT l'insertion : sert aussi de nom de fichier disque
    // (aucune entrée utilisateur dans le chemin, pas de collision).
    const mediaId = crypto.randomUUID();
    const dir = uploadsDir(weddingId);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, `${mediaId}.webp`), processed.data);

    const sortOrder = await db.media
      .aggregate({ where: { weddingId }, _max: { sortOrder: true } })
      .then((agg) => (agg._max.sortOrder ?? -1) + 1);

    const becameCover = existing.coverMediaId === null;
    const media = await db.media.create({
      data: {
        id: mediaId,
        weddingId,
        url: `/api/media/${mediaId}`,
        fileName: path.basename(file.name).slice(0, 120) || "image.webp",
        mimeType: "image/webp",
        fileSize: processed.data.byteLength,
        width: processed.info.width,
        height: processed.info.height,
        sortOrder,
      },
    });

    if (becameCover) {
      await db.wedding.update({
        where: { id: weddingId },
        data: { coverMediaId: mediaId },
      });
    }

    return NextResponse.json(
      { media: toMediaDTO(media, becameCover), becameCover },
      { status: 201 }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
