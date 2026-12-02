import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";

import { cn } from "@/lib/utils";

/**
 * AE WEDDINGS — Champs de formulaire "dark mode or/noir"
 *
 * - AeInput    : champ texte (h-11, focus ring or)
 * - AeTextarea : zone de texte (min-h 120px)
 * - AeLabel    : libellé Montserrat, majuscules espacées
 *
 * Accessibilité : focus-visible or 3px, états aria-invalid gérés,
 * association label/champ via htmlFor (appellé par l'appelant).
 */

function AeInput({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="ae-input"
      className={cn(
        "flex h-11 w-full rounded-lg border border-gold/25 bg-surface/80 px-4 py-2 text-sm text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-all duration-200 placeholder:text-muted-foreground/50 hover:border-gold/40 focus-visible:border-gold focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold/25 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20",
        className
      )}
      {...props}
    />
  );
}

function AeTextarea({
  className,
  ...props
}: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="ae-textarea"
      className={cn(
        "flex min-h-[120px] w-full rounded-lg border border-gold/25 bg-surface/80 px-4 py-3 text-sm text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-all duration-200 placeholder:text-muted-foreground/50 hover:border-gold/40 focus-visible:border-gold focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold/25 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20",
        className
      )}
      {...props}
    />
  );
}

function AeLabel({
  className,
  ...props
}: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="ae-label"
      className={cn(
        "font-ui text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
        className
      )}
      {...props}
    />
  );
}

/** Texte d'aide discret sous un champ */
function AeFieldHint({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      data-slot="ae-field-hint"
      className={cn("text-xs text-muted-foreground/70", className)}
      {...props}
    />
  );
}

export { AeInput, AeTextarea, AeLabel, AeFieldHint };
