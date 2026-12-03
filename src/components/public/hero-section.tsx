import Image from "next/image";

import { Countdown } from "@/components/public/countdown";
import type { PublicWeddingView } from "@/lib/public-view";

/**
 * AE WEDDINGS — Hero du site public /m/[slug] (100svh, LCP-critique).
 *
 * Performance :
 *  · Image de couverture en `priority` -> préchargée dans le head,
 *    `sizes="100vw"` -> le navigateur reçoit le bon variant dès la 1re peinture.
 *  · Dégradés et grain en CSS pur : aucun JS au premier écran.
 *  · Le composant interactif (Countdown) est hydraté séparément ; tout le
 *    reste est du HTML statique servi en streaming.
 */
export function HeroSection({ view }: { view: PublicWeddingView }) {
  const { cover, name, dateText, location, venueName, dateIso } = view;
  const place = venueName ?? location;

  return (
    <section
      className="grain relative flex min-h-[100svh] flex-col items-center justify-center overflow-hidden text-center"
      aria-label={`${name} — notre mariage`}
    >
      {cover ? (
        <Image
          src={cover.url}
          alt={cover.alt || `Photo de couverture — ${name}`}
          fill
          priority
          sizes="100vw"
          quality={85}
          className="object-cover object-center"
        />
      ) : null}

      {/* Voiles de lisibilité (le LCP reste l'image : les dégradés sont CSS pur) */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-b from-ink/85 via-ink/45 to-ink"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,rgba(5,5,5,0.55)_100%)]"
      />

      {/* Anneaux décoratifs (aucune photo disponible) */}
      {!cover ? (
        <>
          <div
            aria-hidden="true"
            className="gold-ring animate-float absolute -left-24 top-16 h-72 w-72 rounded-full opacity-60"
          />
          <div
            aria-hidden="true"
            className="gold-ring animate-float-delayed absolute -right-16 bottom-24 h-96 w-96 rounded-full opacity-40"
          />
        </>
      ) : null}

      <div className="relative z-10 flex flex-col items-center px-6 py-24">
        <p
          className="font-ui text-[11px] uppercase tracking-[0.4em] text-muted-foreground sm:text-xs"
        >
          Nous nous marions
        </p>

        <div aria-hidden="true" className="gold-hairline mt-6 w-40" />

        <h1 className="text-gradient-gold font-display mt-6 text-balance text-5xl font-bold leading-[1.08] sm:text-7xl lg:text-8xl">
          {name}
        </h1>

        {dateText ? (
          <p className="font-display mt-8 text-base tracking-[0.18em] text-cream sm:text-xl">
            {dateText}
          </p>
        ) : null}

        {place ? (
          <p className="mt-3 flex items-center gap-2 font-ui text-sm text-muted-foreground sm:text-base">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              className="h-4 w-4"
              style={{ color: "var(--w-primary, var(--c-gold))" }}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z"
              />
            </svg>
            {place}
          </p>
        ) : null}

        <Countdown dateIso={dateIso} />
      </div>

      {/* Indicateur de défilement */}
      <div
        aria-hidden="true"
        className="absolute bottom-6 left-1/2 z-10 -translate-x-1/2"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          className="h-6 w-6 animate-bounce text-gold/70"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
        </svg>
      </div>
    </section>
  );
}
