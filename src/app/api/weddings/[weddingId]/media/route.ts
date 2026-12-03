import path from "node:path";

import { NextResponse } from "next/server";
import sharp, { type OutputInfo } from "sharp";

import { db } from "@/lib/db";
import { apiErrorResponse, requireUser, toMediaDTO } from "@/lib/api-helpers";
import { assertCsrf } from "@/lib/csrf-guard";
import { getStorageProvider } from "@/lib/storage";
import { assertWeddingRead, assertWeddingWrite } from "@/lib/tenancy";

/**
 * GET  /api/weddings/[weddingId]/media — liste de la galerie (assertWeddingRead)
 * POST /api/weddings/[weddingId]/media — upload d'une image (assertWeddingWrite)
 *
 * Pipeline d'upload (conforme aux exigences de performance du site public) :
 *  1. Validation MIME (jpeg/png/webp/avif/gif) + taille max 8 Mo.
 *  2. Conversion systématique en WebP via sharp : rotation EXIF corrigée,
 *     redimensionnement borné à 1920 px (le plus grand côté), qualité 82.
 *  3. Stockage via l'abstraction StorageProvider (Étape 5) :
 *     `{weddingId}/{uuid}.webp` — local par défaut (uploads/, le fichier
 *     n'est JAMAIS servi en statique, toujours via /api/media/{id} qui
 *     applique la politique de visibilité) ; basculable vers MinIO/S3 par
 *     STORAGE_PROVIDER=s3 sans toucher à cette route.
 *  4. La première image uploadée devient automatiquement la couverture.
 *  5. CSRF : double-submit vérifié par le middleware ET ici (défense en
 *     profondeur, Étape 4).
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
    // CSRF (double-submit) : défense en profondeur — le middleware l'a déjà
    // vérifié ; ici on re-verrifie DANS le handler sensibile.
    assertCsrf(request);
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

    // Identifiant généré AVANT l'insertion : sert aussi de clé de stockage
    // (aucune entrée utilisateur dans le chemin, pas de collision).
    const mediaId = crypto.randomUUID();
    const storage = getStorageProvider();
    const url = await storage.upload(
      processed.data,
      `${weddingId}/${mediaId}.webp`,
      "image/webp"
    );

    const sortOrder = await db.media
      .aggregate({ where: { weddingId }, _max: { sortOrder: true } })
      .then((agg) => (agg._max.sortOrder ?? -1) + 1);

    const becameCover = existing.coverMediaId === null;
    const media = await db.media.create({
      data: {
        id: mediaId,
        weddingId,
        url,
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
