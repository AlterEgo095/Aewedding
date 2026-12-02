"use client";

import * as React from "react";
import {
  Crown,
  ImageOff,
  Images,
  Loader2,
  Star,
  Trash2,
  UploadCloud,
} from "lucide-react";

import type { MediaDTO, MediaUploadResponse } from "@/lib/types";
import { useToast } from "@/hooks/use-toast";
import { AeBadge } from "@/components/ae/ae-badge";
import { AeButton } from "@/components/ae/ae-button";
import { AeCard, AeCardContent, AeCardDescription, AeCardHeader, AeCardTitle } from "@/components/ae/ae-card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * AE WEDDINGS — Onglet Galerie de l'Espace Gestionnaire
 *
 * Upload multi-fichiers (JPEG/PNG/WebP/AVIF/GIF, max 8 Mo) : chaque fichier
 * est converti en WebP par l'API (sharp, max 1920 px). La première image
 * devient la couverture du Hero ; une image non couverture peut être
 * promue via "Définir comme couverture".
 *
 * Affichage via <img> volontaire (pas next/image) : les fichiers sont
 * pré-optimisés à l'upload et servis avec un cache immuable par /api/media —
 * une double optimisation serait inutile. Aperçus en thumbnails CSS.
 */

type GalleryManagerProps = {
  weddingId: string;
  media: MediaDTO[];
  canWrite: boolean;
  onMediaChange: (media: MediaDTO[]) => void;
  onCoverChange: (mediaId: string | null) => void;
};

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export function GalleryManager({
  weddingId,
  media,
  canWrite,
  onMediaChange,
  onCoverChange,
}: GalleryManagerProps) {
  const { toast } = useToast();
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  // Miroir de la prop media : la boucle d'upload lit l'état à jour sans
  // dépendre de closures périmées (props en avance de phase pendant le loop).
  const mediaRef = React.useRef<MediaDTO[]>(media);
  React.useEffect(() => {
    mediaRef.current = media;
  }, [media]);
  const [uploading, setUploading] = React.useState(0); // fichiers restants
  const [pendingDelete, setPendingDelete] = React.useState<MediaDTO | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    if (!canWrite) return;

    const list = Array.from(files);
    setUploading(list.length);
    // Réinitialise l'input : réuploader le même fichier doit re-déclencher onChange.
    if (inputRef.current) inputRef.current.value = "";

    for (const file of list) {
      try {
        const body = new FormData();
        body.append("file", file);
        const res = await fetch(`/api/weddings/${weddingId}/media`, {
          method: "POST",
          body,
        });
        const data = (await res.json().catch(() => null)) as
          | (MediaUploadResponse & { error?: string })
          | null;

        if (!res.ok || !data?.media) {
          throw new Error(data?.error ?? "Upload impossible.");
        }

        onMediaChange(
          [...(mediaRef.current ?? []), data.media].map((m) => ({
            ...m,
            isCover: data.becameCover ? m.id === data.media.id : m.isCover,
          }))
        );
        if (data.becameCover) onCoverChange(data.media.id);

        toast({
          title: data.becameCover ? "Image ajoutée — couverture définie" : "Image ajoutée",
          description: `${file.name} (${formatBytes(data.media.fileSize)} en WebP)`,
        });
      } catch (error) {
        toast({
          title: `Upload échoué : ${file.name}`,
          description:
            error instanceof Error ? error.message : "Une erreur est survenue.",
          variant: "destructive",
        });
      } finally {
        setUploading((n) => Math.max(0, n - 1));
      }
    }
  }

  async function handleSetCover(target: MediaDTO) {
    if (!canWrite || target.isCover) return;
    try {
      const res = await fetch(`/api/weddings/${weddingId}/media/${target.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "setCover" }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error ?? "Opération impossible.");

      onCoverChange(target.id);
      toast({
        title: "Couverture mise à jour",
        description: `${target.fileName} illustre désormais le hero du site public.`,
      });
    } catch (error) {
      toast({
        title: "Échec",
        description: error instanceof Error ? error.message : "Une erreur est survenue.",
        variant: "destructive",
      });
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete || deleting) return;
    const target = pendingDelete;
    setDeleting(true);
    try {
      const res = await fetch(`/api/weddings/${weddingId}/media/${target.id}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error ?? "Suppression impossible.");

      const wasCover = target.isCover;
      onMediaChange(
        (mediaRef.current ?? []).filter((m) => m.id !== target.id)
      );
      if (wasCover) onCoverChange(null);

      toast({ title: "Image supprimée", description: target.fileName });
      setPendingDelete(null);
    } catch (error) {
      toast({
        title: "Échec de la suppression",
        description: error instanceof Error ? error.message : "Une erreur est survenue.",
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  }

  const cover = media.find((m) => m.isCover) ?? null;

  return (
    <AeCard variant="glass">
      <AeCardHeader>
        <AeCardTitle className="flex items-center gap-2.5">
          <Images aria-hidden className="size-4 text-gold" />
          Galerie photos
        </AeCardTitle>
        <AeCardDescription>
          Photos diffusées sur le site public (masonry) et photo de couverture du
          hero. Conversion WebP automatique pour un chargement rapide.
        </AeCardDescription>
      </AeCardHeader>
      <AeCardContent className="flex flex-col gap-6">
        {/* Zone d'upload */}
        <label
          className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-gold/30 bg-gold/[0.04] px-6 py-10 text-center transition-colors hover:border-gold/60 hover:bg-gold/[0.08] aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          aria-disabled={!canWrite || uploading > 0}
        >
          {uploading > 0 ? (
            <>
              <Loader2 aria-hidden className="size-7 animate-spin text-gold" />
              <span className="font-ui text-[13px] font-semibold uppercase tracking-[0.16em] text-gold-light">
                Upload en cours ({uploading} fichier{uploading > 1 ? "s" : ""})
              </span>
            </>
          ) : (
            <>
              <UploadCloud aria-hidden className="size-7 text-gold" />
              <span className="font-ui text-[13px] font-semibold uppercase tracking-[0.16em] text-cream">
                Ajouter des photos
              </span>
              <span className="text-xs text-muted-foreground">
                JPEG, PNG, WebP, AVIF ou GIF — 8 Mo max par fichier
              </span>
            </>
          )}
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
            multiple
            className="sr-only"
            disabled={!canWrite || uploading > 0}
            onChange={(e) => handleFiles(e.target.files)}
            aria-label="Sélectionner des photos à ajouter à la galerie"
          />
        </label>

        {/* Grille des médias */}
        {media.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-gold/15 bg-surface-2/60 px-6 py-12 text-center">
            <ImageOff aria-hidden className="size-8 text-gold/70" />
            <p className="font-display text-lg font-semibold text-cream">
              Aucune photo pour l&apos;instant
            </p>
            <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
              Ajoutez la photo de couverture du hero puis les photos de la
              galerie publique. La première image devient automatiquement la
              couverture.
            </p>
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {media.map((item) => (
              <li
                key={item.id}
                className="group relative overflow-hidden rounded-2xl border border-gold/20 bg-surface-2"
              >
                {/* Image pré-optimisée WebP (sharp, max 1920 px) servie avec
                    un cache immuable : <img> volontaire, pas de double
                    optimisation Next/image nécessaire. */}
                <img
                  src={item.url}
                  alt={item.fileName}
                  width={item.width ?? undefined}
                  height={item.height ?? undefined}
                  loading="lazy"
                  className="aspect-square w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                />
                {item.isCover ? (
                  <span className="absolute left-2 top-2">
                    <AeBadge variant="solid">
                      <Crown aria-hidden />
                      Couverture
                    </AeBadge>
                  </span>
                ) : null}
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-[image:linear-gradient(to_top,rgba(5,5,5,0.92),transparent)] p-2.5 opacity-0 transition-opacity duration-300 group-hover:opacity-100 focus-within:opacity-100">
                  {!item.isCover ? (
                    <AeButton
                      variant="outline"
                      size="sm"
                      onClick={() => handleSetCover(item)}
                      disabled={!canWrite}
                      aria-label={`Définir ${item.fileName} comme couverture`}
                    >
                      <Star aria-hidden />
                      Couverture
                    </AeButton>
                  ) : null}
                  <AeButton
                    variant="ghost"
                    size="sm"
                    onClick={() => setPendingDelete(item)}
                    disabled={!canWrite}
                    aria-label={`Supprimer ${item.fileName}`}
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 aria-hidden />
                  </AeButton>
                </div>
              </li>
            ))}
          </ul>
        )}

        {cover ? (
          <p className="text-xs text-muted-foreground">
            Couverture actuelle : <span className="text-gold-light">{cover.fileName}</span>
            {cover.width && cover.height
              ? ` — ${cover.width} × ${cover.height} px (${formatBytes(cover.fileSize)})`
              : ""}
          </p>
        ) : null}
      </AeCardContent>

      {/* Confirmation de suppression */}
      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-cream">
              Supprimer cette image ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              « {pendingDelete?.fileName} » sera retirée définitivement de la
              galerie{pendingDelete?.isCover ? " et ne servira plus de couverture" : ""}.
              Cette action est irréversible.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
              disabled={deleting}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {deleting ? (
                <Loader2 aria-hidden className="animate-spin" />
              ) : (
                <Trash2 aria-hidden />
              )}
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AeCard>
  );
}
