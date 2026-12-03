"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";

import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PublicMediaView } from "@/lib/public-view";

/**
 * AE WEDDINGS — Galerie Masonry du site public /m/[slug] + visionneuse.
 *
 * Layout : colonnes CSS (pas de JS de layout), ratios naturels portés par
 * width/height stockés à l'upload -> aucune réserve d'espace approximative,
 * zéro CLS. Les images sont servies en WebP pré-optimisé via /api/media/{id}
 * (cache immuable) puis re-découpées par l'optimiseur next/image selon
 * la densité d'écran.
 *
 * Visionneuse : dialog shadcn, navigation clavier ← →, compteur, léger
 * (pas de swipe-junk JS), accessible (aria-labels, Escape ferme).
 */
export function GalleryMasonry({ items }: { items: PublicMediaView[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const isOpen = openIndex !== null;

  const showPrev = useCallback(() => {
    setOpenIndex((current) =>
      current === null ? null : (current - 1 + items.length) % items.length
    );
  }, [items.length]);

  const showNext = useCallback(() => {
    setOpenIndex((current) =>
      current === null ? null : (current + 1) % items.length
    );
  }, [items.length]);

  // Navigation clavier dans la visionneuse
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") showPrev();
      if (event.key === "ArrowRight") showNext();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, showPrev, showNext]);

  const current = openIndex !== null ? items[openIndex] : null;

  return (
    <>
      <div className="columns-2 gap-3 sm:columns-3 sm:gap-4 lg:columns-4 [&>*]:mb-3 sm:[&>*]:mb-4">
        {items.map((item, index) => (
          <figure key={item.id} className="break-inside-avoid">
            <button
              type="button"
              onClick={() => setOpenIndex(index)}
              aria-label={`Agrandir la photo : ${item.alt}`}
              className="group relative block w-full cursor-zoom-in overflow-hidden rounded-2xl border border-border/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Image
                src={item.url}
                alt={item.alt}
                width={item.width ?? 800}
                height={item.height ?? 1000}
                sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                className="h-auto w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink/60 via-transparent to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100"
              />
            </button>
          </figure>
        ))}
      </div>

      <Dialog open={isOpen} onOpenChange={(open) => !open && setOpenIndex(null)}>
        <DialogContent
          className="max-w-[95vw] border-none bg-transparent p-0 shadow-none focus:outline-none sm:max-w-[90vw]"
          aria-describedby={undefined}
        >
          <DialogTitle className="sr-only">
            {current ? `Photo : ${current.alt}` : "Photo du mariage"}
          </DialogTitle>

          {current ? (
            <div className="relative flex flex-col items-center">
              <Image
                src={current.url}
                alt={current.alt}
                width={current.width ?? 1600}
                height={current.height ?? 1200}
                sizes="90vw"
                className="max-h-[80vh] w-auto max-w-full rounded-xl object-contain"
                priority
              />

              <p className="mt-4 font-ui text-xs uppercase tracking-[0.25em] text-muted-foreground">
                {itemAlt(current)} — {(openIndex ?? 0) + 1} / {items.length}
              </p>

              {items.length > 1 ? (
                <div className="mt-4 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={showPrev}
                    aria-label="Photo précédente"
                    className="glass flex h-11 w-11 items-center justify-center rounded-full text-cream transition-colors hover:bg-accent"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={showNext}
                    aria-label="Photo suivante"
                    className="glass flex h-11 w-11 items-center justify-center rounded-full text-cream transition-colors hover:bg-accent"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
                    </svg>
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function itemAlt(item: PublicMediaView): string {
  return item.alt.length > 40 ? `${item.alt.slice(0, 40)}…` : item.alt;
}
