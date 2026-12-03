import { promises as fs } from "node:fs";
import path from "node:path";

import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { assertWeddingAccess } from "@/lib/tenancy";
import { getSessionUser } from "@/lib/auth";
import { getStorageProvider } from "@/lib/storage";

/**
 * GET /api/media/[mediaId] — service du fichier image.
 *
 * Politique de visibilité (équivalent RLS) :
 *  · mariage publié et non suspendu  -> image servie (portail invité, <img>).
 *  · sinon (brouillon / suspendu)    -> servie UNIQUEMENT si l'appelant est
 *    membre du tenant (ou super_admin). Les cookies de session sont
 *    automatiquement envoyés par les requêtes <img> same-origin.
 *  · tout autre cas -> 404 (aucune fuite d'existence : un média d'un mariage
 *    brouillon "n'existe pas" pour l'extérieur, comme la page /m/[slug]).
 *
 * Les fichiers sont pré-optimisés à l'upload (WebP, max 1920 px) : servis
 * bruts avec un cache immuable — pas de double optimisation Next/image.
 *
 * STORAGE (Étape 5) : avec le provider LOCAL (défaut), le fichier est lu
 * depuis uploads/. Avec un provider OBJET (S3/MinIO), la route redirige
 * (302) vers l'URL objet retournée par getUrl() — la politique de visibilité
 * ci-dessus reste appliquée AVANT toute redirection, et le front/navigateur
 * suit la redirection sans modification.
 */

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ mediaId: string }> }
) {
  const { mediaId } = await params;

  const media = await db.media.findUnique({
    where: { id: mediaId },
    include: {
      wedding: { select: { id: true, status: true, suspendedAt: true } },
    },
  });
  if (!media) {
    return new NextResponse(null, { status: 404 });
  }

  const isPubliclyVisible =
    media.wedding.status === "published" && media.wedding.suspendedAt === null;

  if (!isPubliclyVisible) {
    const user = await getSessionUser();
    if (!user) {
      return new NextResponse(null, { status: 404 });
    }
    try {
      await assertWeddingAccess(user.id, media.wedding.id);
    } catch {
      return new NextResponse(null, { status: 404 });
    }
  }

  const storage = getStorageProvider();
  const storagePath = `${media.wedding.id}/${media.id}.webp`;

  // Provider objet (S3/MinIO) : redirection vers l'URL objet (après le
  // contrôle de visibilité ci-dessus). Cache immuable conservé.
  if (storage.id !== "local") {
    return new NextResponse(null, {
      status: 302,
      headers: {
        Location: storage.getUrl(storagePath),
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  }

  // Provider LOCAL : lecture du fichier pré-optimisé.
  let file: Buffer;
  try {
    file = await fs.readFile(
      path.join(process.cwd(), "uploads", storagePath)
    );
  } catch {
    // Ligne SQL sans fichier disque (stockage nettoyé) : 404 propre.
    return new NextResponse(null, { status: 404 });
  }

  return new NextResponse(new Uint8Array(file), {
    status: 200,
    headers: {
      "Content-Type": media.mimeType,
      "Content-Length": String(file.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
