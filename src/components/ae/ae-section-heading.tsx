import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * AE WEDDINGS — En-tête de section
 *
 * Eyebrow (Montserrat, majuscules, filets or) + titre Cinzel massif
 * (clamp fluide) + description optionnelle. `align` pilote l'axe.
 */
export interface AeSectionHeadingProps {
  /** Libellé d'accroche affiché au-dessus du titre */
  eyebrow?: string;
  /** Titre — accepte un ReactNode pour intégrer un fragment en dégradé or */
  title: React.ReactNode;
  /** Paragraphe descriptif sous le titre */
  description?: string;
  /** Alignement du bloc */
  align?: "left" | "center";
  /** id appliqué au h2 (pour aria-labelledby de la section parente) */
  id?: string;
  className?: string;
}

function AeSectionHeading({
  eyebrow,
  title,
  description,
  align = "center",
  id,
  className,
}: AeSectionHeadingProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-4",
        align === "center" ? "items-center text-center" : "items-start text-left",
        className
      )}
    >
      {eyebrow ? (
        <span className="inline-flex items-center gap-3 font-ui text-[11px] font-semibold uppercase tracking-[0.3em] text-gold">
          <span
            aria-hidden
            className="inline-block h-px w-8 bg-gradient-to-r from-transparent to-gold/70"
          />
          {eyebrow}
          <span
            aria-hidden
            className="inline-block h-px w-8 bg-gradient-to-l from-transparent to-gold/70"
          />
        </span>
      ) : null}
      <h2
        id={id}
        className="font-display text-[clamp(1.8rem,4.2vw,3rem)] font-bold leading-[1.15] tracking-tight text-cream"
      >
        {title}
      </h2>
      {description ? (
        <p
          className={cn(
            "text-base leading-relaxed text-muted-foreground sm:text-lg",
            align === "center" ? "max-w-2xl" : "max-w-xl"
          )}
        >
          {description}
        </p>
      ) : null}
    </div>
  );
}

export { AeSectionHeading };
