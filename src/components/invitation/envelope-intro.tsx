"use client";

import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ChevronDown } from "lucide-react";

import { AeButton } from "@/components/ae/ae-button";

/**
 * AE WEDDINGS — Enveloppe d'invitation animée (portail invité)
 *
 * Séquence : sceau de cire qui se dissout -> rabat qui s'ouvre (3D) ->
 * carte qui s'élève de l'enveloppe -> transition vers la vue complète.
 *
 * Accessibilité & motion : le sceau est un vrai bouton clavier ; si
 * `prefers-reduced-motion` est actif, on court-circuite l'animation et
 * on révèle directement l'invitation (règle Master Prompt).
 */

type EnvelopeIntroProps = {
  weddingName: string;
  guestName: string;
  onComplete: () => void;
};

/** Initiales du couple depuis un nom type "Jeanne & Laurent" -> "JL". */
function coupleInitials(name: string): string {
  const letters = Array.from(name.toUpperCase()).filter((c) =>
    /[A-ZÀ-ÖØ-Þ]/.test(c)
  );
  if (letters.length === 0) return "AE";

  const parts = name.split(/[&,·+]/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const first = Array.from(parts[0].toUpperCase()).find((c) =>
      /[A-ZÀ-ÖØ-Þ]/.test(c)
    );
    const second = Array.from(parts[1].toUpperCase()).find((c) =>
      /[A-ZÀ-ÖØ-Þ]/.test(c)
    );
    if (first && second) return `${first}${second}`;
  }
  return `${letters[0]}${letters[1] ?? ""}`;
}

const EASE_OPEN: [number, number, number, number] = [0.65, 0, 0.35, 1];
const EASE_RISE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function EnvelopeIntro({
  weddingName,
  guestName,
  onComplete,
}: EnvelopeIntroProps) {
  const prefersReduced = useReducedMotion();
  const [opening, setOpening] = React.useState(false);
  const completedRef = React.useRef(false);
  const timerRef = React.useRef<number | null>(null);

  const initials = React.useMemo(() => coupleInitials(weddingName), [weddingName]);

  /** Lance la séquence d'ouverture (ou révèle directement sans animation). */
  const handleOpen = React.useCallback(() => {
    if (opening || completedRef.current) return;
    if (prefersReduced) {
      completedRef.current = true;
      onComplete();
      return;
    }
    setOpening(true);
    // Fin de séquence après l'élévation de la carte (rabat 0.35+0.7s, carte 0.8+0.9s).
    timerRef.current = window.setTimeout(() => {
      if (!completedRef.current) {
        completedRef.current = true;
        onComplete();
      }
    }, 2100);
  }, [onComplete, opening, prefersReduced]);

  // Nettoyage du timer si le composant est démonté en cours d'animation.
  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <div className="flex flex-col items-center gap-10 text-center">
      {/* Mention "Pour {invité}" au-dessus de l'enveloppe */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="space-y-3"
      >
        <p className="font-ui text-[11px] font-semibold uppercase tracking-[0.3em] text-gold/80">
          Vous êtes convié
        </p>
        <p className="font-display text-2xl font-bold text-cream sm:text-3xl">
          {guestName}
        </p>
      </motion.div>

      {/* Enveloppe */}
      <div style={{ perspective: 1400 }} className="relative">
        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.7, ease: "easeOut" }}
          className="relative h-[280px] w-[min(88vw,420px)] sm:h-[300px]"
        >
          <div
            className={
              opening
                ? "absolute inset-0"
                : "absolute inset-0 animate-float motion-reduce:animate-none"
            }
          >
            {/* Panneau arrière */}
            <div className="absolute inset-0 z-0 rounded-2xl border border-gold/30 bg-surface-2 shadow-[0_40px_120px_rgba(0,0,0,0.55)]" />

            {/* Carte intérieure — s'élève à l'ouverture */}
            <motion.div
              initial={false}
              animate={opening ? { y: "-118%", scale: 1.04 } : { y: "6%", scale: 0.97 }}
              transition={
                opening
                  ? { duration: 0.9, delay: 0.8, ease: EASE_RISE }
                  : { duration: 0 }
              }
              className="absolute inset-x-[6%] top-[7%] bottom-[13%] z-10 flex flex-col items-center justify-center gap-3 rounded-xl border border-gold/40 bg-[#0c0c0e] px-6 py-5 text-center shadow-[0_18px_60px_rgba(0,0,0,0.5)]"
            >
              <span
                aria-hidden
                className="size-2.5 rotate-45 bg-gradient-to-br from-gold-light to-gold shadow-[0_0_16px_rgba(212,175,55,0.6)]"
              />
              <p className="font-ui text-[10px] font-semibold uppercase tracking-[0.28em] text-gold/80">
                Invitation
              </p>
              <p className="font-display text-lg font-bold leading-snug text-cream sm:text-xl">
                {weddingName}
              </p>
              <span
                aria-hidden
                className="h-px w-2/3 bg-gradient-to-r from-transparent via-gold/60 to-transparent"
              />
              <p className="text-xs text-muted-foreground">
                Une annonce vous attend…
              </p>
            </motion.div>

            {/* Poche avant (couvre le bas de la carte) */}
            <div
              aria-hidden
              className="absolute inset-x-0 bottom-0 z-20 h-[58%] rounded-b-2xl border-t border-gold/25 bg-surface"
              style={{
                clipPath: "polygon(0 100%, 0 20%, 50% 64%, 100% 20%, 100% 100%)",
              }}
            />

            {/* Rabat — pivote en 3D à l'ouverture */}
            <motion.div
              aria-hidden
              initial={false}
              animate={opening ? { rotateX: 180 } : { rotateX: 0 }}
              transition={
                opening
                  ? { duration: 0.7, delay: 0.35, ease: EASE_OPEN }
                  : { duration: 0 }
              }
              style={{
                transformOrigin: "top center",
                transformStyle: "preserve-3d",
                backfaceVisibility: "visible",
              }}
              className="absolute inset-x-0 top-0 z-30 h-[55%] rounded-t-2xl"
            >
              <div
                className="absolute inset-0 bg-gradient-to-b from-surface-2 to-surface border-x border-t border-gold/30"
                style={{ clipPath: "polygon(0 0, 100% 0, 50% 100%)" }}
              />
            </motion.div>

            {/* Sceau de cire */}
            <motion.button
              type="button"
              onClick={handleOpen}
              aria-label="Ouvrir l'invitation"
              initial={false}
              animate={
                opening
                  ? { scale: 1.3, opacity: 0, rotate: 10 }
                  : { scale: 1, opacity: 1, rotate: 0 }
              }
              transition={
                opening
                  ? { duration: 0.45, delay: 0.05, ease: "easeOut" }
                  : { duration: 0 }
              }
              className="absolute left-1/2 top-[55%] z-40 flex size-16 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full font-display text-lg font-bold text-[#101010] shadow-[0_10px_36px_rgba(212,175,55,0.4),inset_0_2px_6px_rgba(255,255,255,0.35)] transition-transform duration-200 hover:scale-105 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold/50 motion-reduce:hover:scale-100 sm:size-[68px]"
              style={{
                backgroundImage: "var(--gradient-gold)",
              }}
            >
              {initials}
            </motion.button>
          </div>
        </motion.div>
      </div>

      {/* CTA principal */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, delay: 0.25 }}
        className="flex flex-col items-center gap-2"
      >
        <AeButton
          variant="primary"
          size="lg"
          onClick={handleOpen}
          disabled={opening}
        >
          {opening ? "Ouverture…" : "Ouvrir l'invitation"}
        </AeButton>
        {!opening ? (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground/70">
            <ChevronDown aria-hidden className="size-3.5 text-gold/70" />
            Brisez le sceau pour découvrir votre invitation
          </p>
        ) : null}
      </motion.div>
    </div>
  );
}
