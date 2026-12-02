import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/**
 * AE WEDDINGS — Bouton "Royal Tech"
 *
 * - primary  : dégradé or 135° + balayage de brillance au survol (shine)
 * - outline  : liseré or, fond transparent
 * - ghost    : texte discret, halo or léger
 * - dark     : surface élevée, bordure or subtile
 * - link     : lien doré souligné
 *
 * Accessibilité : cibles >= 44px (h-11), focus-visible ring or,
 * labels portés par le contenu ou aria-label de l'appelant.
 */
const aeButtonVariants = cva(
  "group/btn relative inline-flex select-none items-center justify-center gap-2.5 whitespace-nowrap overflow-hidden rounded-full font-ui text-[13px] font-semibold uppercase tracking-[0.18em] transition-all duration-300 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-[image:var(--gradient-gold)] text-[#050505] shadow-[0_4px_24px_rgba(212,175,55,0.25)] hover:shadow-[0_8px_40px_rgba(212,175,55,0.45)] hover:brightness-110 active:brightness-95 after:pointer-events-none after:absolute after:inset-0 after:-translate-x-full after:bg-[linear-gradient(105deg,transparent_30%,rgba(255,255,255,0.5)_50%,transparent_70%)] after:transition-transform after:duration-700 after:ease-out hover:after:translate-x-full",
        outline:
          "border border-gold/40 bg-transparent text-gold-light hover:border-gold/70 hover:bg-gold/10 active:bg-gold/15",
        ghost:
          "text-muted-foreground hover:bg-gold/5 hover:text-gold-light",
        dark:
          "border border-gold/20 bg-surface-2 text-cream hover:border-gold/50 hover:bg-surface",
        link:
          "text-gold underline-offset-4 hover:underline normal-case tracking-normal font-medium",
      },
      size: {
        sm: "h-9 px-4",
        default: "h-11 px-6",
        lg: "h-12 px-8 text-sm",
        xl: "h-14 px-10 text-sm",
        icon: "h-11 w-11",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  }
);

export interface AeButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof aeButtonVariants> {
  asChild?: boolean;
}

function AeButton({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: AeButtonProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      data-slot="ae-button"
      className={cn(aeButtonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { AeButton, aeButtonVariants };
