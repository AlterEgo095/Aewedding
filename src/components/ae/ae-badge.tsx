import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/**
 * AE WEDDINGS — Badge "Royal Tech"
 * Étiquettes courtes (eyebrow, statuts, chips de capacités IA).
 *
 * Variants sémantiques RSVP agrégé (Phase 7.5-4a, décision D8) :
 *  · success → « Tous confirmés » (vert) ; warning → « Partiel » (orange) ;
 *  · danger → « Décliné » (rouge) ; « En attente » reste sur `outline`
 *    (gris) — contraste vérifié ≥ 4,5:1 sur fond #0b0b0d (décision P2 :
 *    text-muted-foreground #a0a0a0 ≈ 7,5:1 ; emerald-300 / amber-300 /
 *    red-300 ≥ 9:1).
 */
const aeBadgeVariants = cva(
  "inline-flex w-fit items-center gap-2 rounded-full border px-3.5 py-1.5 font-ui text-[11px] font-semibold uppercase tracking-[0.16em] [&_svg]:size-3.5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        gold: "border-gold/30 bg-gold/10 text-gold-light",
        solid:
          "border-transparent bg-[image:var(--gradient-gold)] text-[#050505]",
        outline: "border-gold/25 bg-transparent text-muted-foreground",
        muted: "border-border bg-surface-2 text-muted-foreground",
        success: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
        warning: "border-amber-400/30 bg-amber-400/10 text-amber-300",
        danger: "border-red-400/30 bg-red-400/10 text-red-300",
      },
    },
    defaultVariants: {
      variant: "gold",
    },
  }
);

export interface AeBadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof aeBadgeVariants> {}

function AeBadge({ className, variant, ...props }: AeBadgeProps) {
  return (
    <span
      data-slot="ae-badge"
      className={cn(aeBadgeVariants({ variant, className }))}
      {...props}
    />
  );
}

export { AeBadge, aeBadgeVariants };
