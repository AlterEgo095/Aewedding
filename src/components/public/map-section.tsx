import type { MapEmbed } from "@/lib/public-view";

/**
 * AE WEDDINGS — Section "Le Lieu" du site public /m/[slug].
 *
 * Sécurité : seules les URL Google Maps résolues par resolveMapEmbed()
 * sont intégrées en iframe (endpoint output=embed officiel ou lien
 * /maps/embed fourni par le gestionnaire). Tout autre URL n'est jamais
 * iframe-ée — uniquement proposée en lien externe (anti-clickjacking).
 *
 * Performance : iframe en loading="lazy" (hors LCP), ratio 16/10.
 */
export function MapSection({
  map,
  venueName,
  location,
}: {
  map: MapEmbed;
  venueName: string | null;
  location: string | null;
}) {
  if (map.kind === "none") return null;

  const place = venueName ?? location;

  return (
    <section id="lieu" className="relative mx-auto w-full max-w-5xl px-6 py-24 sm:py-32">
      <header className="text-center">
        <p className="font-ui text-[11px] uppercase tracking-[0.4em] text-muted-foreground">
          Pour nous trouver
        </p>
        <h2 className="text-gradient-gold font-display mt-4 text-3xl font-bold sm:text-5xl">
          Le lieu de réception
        </h2>
        <div aria-hidden="true" className="gold-hairline mx-auto mt-6 w-52" />
        {place ? (
          <p className="mx-auto mt-6 max-w-xl text-balance text-sm leading-relaxed text-muted-foreground sm:text-base">
            {venueName ? `${venueName} — ` : ""}
            {location}
          </p>
        ) : null}
      </header>

      <div className="glass mt-12 overflow-hidden rounded-3xl">
        {map.kind === "embed" ? (
          <iframe
            src={map.src}
            title={place ? `Carte — ${place}` : "Carte du lieu de réception"}
            loading="lazy"
            allowFullScreen
            referrerPolicy="no-referrer-when-downgrade"
            className="h-[300px] w-full border-0 sm:h-[420px]"
          />
        ) : (
          /* Variante sans iframe : carte stylisée en lien externe uniquement */
          <div className="flex flex-col items-center gap-4 px-6 py-14 text-center">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              className="h-10 w-10 text-gold"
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
            <p className="font-display text-lg text-cream">
              {place ?? "Lieu communiqué prochainement"}
            </p>
          </div>
        )}

        <div className="flex justify-center border-t border-border/50 px-6 py-5">
          <a
            href={map.directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full px-6 py-3 font-ui text-xs font-semibold uppercase tracking-[0.2em] text-ink transition-transform hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{
              background:
                "linear-gradient(135deg, var(--w-accent, #f3e5ab) 0%, var(--w-primary, #d4af37) 100%)",
            }}
          >
            Ouvrir l&apos;itinéraire
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="h-4 w-4"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"
              />
            </svg>
          </a>
        </div>
      </div>
    </section>
  );
}
