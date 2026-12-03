import type { PublicProgramItem } from "@/lib/public-view";

/**
 * AE WEDDINGS — Timeline du programme (site public /m/[slug]).
 *
 * Composant 100% serveur : zéro JS, zéro hydratation. Ligne verticale or,
 * pastilles horaires en glass, typographie Cinzel. Le tri est déjà appliqué
 * côté base de données (time asc, sortOrder asc).
 */
export function ProgramTimeline({ program }: { program: PublicProgramItem[] }) {
  return (
    <section id="programme" className="relative mx-auto w-full max-w-5xl px-6 py-24 sm:py-32">
      <header className="text-center">
        <p className="font-ui text-[11px] uppercase tracking-[0.4em] text-muted-foreground">
          Le déroulé
        </p>
        <h2 className="text-gradient-gold font-display mt-4 text-3xl font-bold sm:text-5xl">
          Programme de la journée
        </h2>
        <div aria-hidden="true" className="gold-hairline mx-auto mt-6 w-52" />
      </header>

      <ol className="relative mx-auto mt-16 max-w-2xl">
        {/* Ligne verticale */}
        <div
          aria-hidden="true"
          className="absolute bottom-4 left-[76px] top-2 w-px bg-gradient-to-b from-transparent via-gold/40 to-transparent sm:left-[92px]"
        />

        {program.map((event) => (
          <li key={event.id} className="relative flex gap-5 pb-10 last:pb-0 sm:gap-7">
            {/* Heure */}
            <div className="w-[60px] shrink-0 pt-1 text-right sm:w-[72px]">
              <span
                className="font-display text-base font-semibold tabular-nums sm:text-lg"
                style={{ color: "var(--w-accent, var(--c-gold-light))" }}
              >
                {event.time}
              </span>
            </div>

            {/* Pastille */}
            <div className="relative shrink-0 pt-2">
              <span
                aria-hidden="true"
                className="block h-3 w-3 rounded-full border-2 bg-ink"
                style={{ borderColor: "var(--w-primary, var(--c-gold))" }}
              />
            </div>

            {/* Contenu */}
            <div className="glass min-w-0 flex-1 rounded-2xl px-5 py-4">
              <h3 className="font-display text-base font-semibold text-cream sm:text-lg">
                {event.title}
              </h3>
              {event.description ? (
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {event.description}
                </p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
