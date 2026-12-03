"use client";

import { useEffect, useState } from "react";

/**
 * AE WEDDINGS — Compte à rebours du site public /m/[slug].
 *
 * Stratégie d'hydratation sans mismatch : le rendu serveur ET le premier
 * rendu client affichent des "--" ; l'horloge réelle démarre en useEffect.
 * (L'heure du visiteur différerait de celle du serveur -> jamais de date
 * calculée pendant l'hydratation.)
 *
 * Le fuseau du visiteur s'applique naturellement : dateIso est en UTC et
 * la comparaison se fait en timestamps absolus.
 */

type Remaining = {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
};

const PLACEHOLDER = "--";

function formatUnit(value: number): string {
  return String(value).padStart(2, "0");
}

function remainingFrom(targetMs: number, nowMs: number): Remaining {
  const diff = Math.max(0, targetMs - nowMs);
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return { days, hours, minutes, seconds };
}

export function Countdown({ dateIso }: { dateIso: string | null }) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    // Première mesure différée (hors du corps de l'effet) : le rendu serveur
    // et le premier rendu client affichent tous deux les "--", puis l'horloge
    // prend le relais. setInterval est une source externe : setState dans son
    // callback est le pattern recommandé.
    const tick = () => setNow(Date.now());
    const initial = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, []);

  if (!dateIso) return null;

  const targetMs = new Date(dateIso).getTime();
  if (Number.isNaN(targetMs)) return null;

  const isDay = now !== null && targetMs - now <= 0;
  const r = now === null ? null : remainingFrom(targetMs, now);

  const units = [
    { label: "Jours", value: r ? formatUnit(r.days) : PLACEHOLDER },
    { label: "Heures", value: r ? formatUnit(r.hours) : PLACEHOLDER },
    { label: "Min", value: r ? formatUnit(r.minutes) : PLACEHOLDER },
    { label: "Sec", value: r ? formatUnit(r.seconds) : PLACEHOLDER },
  ];

  return (
    <div
      className="glass gold-glow mt-10 inline-flex items-stretch gap-1 rounded-2xl px-4 py-5 sm:gap-2 sm:px-8"
      role="timer"
      aria-label={
        isDay ? "Le grand jour est arrivé" : "Compte à rebours avant le mariage"
      }
    >
      {isDay ? (
        <p className="font-display text-lg tracking-[0.22em] text-gradient-gold uppercase px-4 py-2 sm:text-xl">
          C&apos;est le grand jour
        </p>
      ) : (
        units.map((unit, index) => (
          <div
            key={unit.label}
            className={`flex min-w-[4.25rem] flex-col items-center px-1 sm:min-w-[5.5rem] sm:px-2 ${
              index < units.length - 1 ? "sm:border-r sm:border-border/60" : ""
            }`}
          >
            <span
              className="font-display text-2xl font-semibold tabular-nums text-cream sm:text-4xl"
              style={{ color: "var(--w-accent, var(--c-gold-light))" }}
            >
              {unit.value}
            </span>
            <span className="mt-2 font-ui text-[10px] uppercase tracking-[0.25em] text-muted-foreground sm:text-xs">
              {unit.label}
            </span>
          </div>
        ))
      )}
    </div>
  );
}
