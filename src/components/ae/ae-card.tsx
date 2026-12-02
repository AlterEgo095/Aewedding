import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/**
 * AE WEDDINGS — Carte glassmorphism "Royal Tech"
 *
 * - glass : fond vitré translucide + blur + bordure or 20 %
 * - solid : surface pleine, bordure discrète
 * - glow  : glass + halo or prononcé (cartes héros)
 * - plain : transparent (mise en page libre)
 *
 * `hoverable` ajoute une élévation au survol (translateY + liseré or).
 */
const aeCardVariants = cva("relative rounded-2xl transition-all duration-300", {
  variants: {
    variant: {
      glass:
        "glass text-cream shadow-[0_10px_50px_rgba(0,0,0,0.45)] hover:border-gold/40 hover:shadow-[0_0_60px_rgba(212,175,55,0.1)]",
      solid:
        "border border-border bg-surface text-cream hover:border-gold/35",
      glow:
        "glass border border-gold/30 text-cream shadow-[var(--glow-gold)] hover:shadow-[0_0_70px_rgba(212,175,55,0.22)] hover:border-gold/50",
      plain: "bg-transparent text-cream",
    },
    hoverable: {
      true: "hover:-translate-y-1",
      false: "",
    },
  },
  defaultVariants: {
    variant: "glass",
    hoverable: false,
  },
});

export interface AeCardProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof aeCardVariants> {
  hoverable?: boolean;
}

function AeCard({ className, variant, hoverable, ...props }: AeCardProps) {
  return (
    <div
      data-slot="ae-card"
      className={cn(aeCardVariants({ variant, hoverable, className }))}
      {...props}
    />
  );
}

function AeCardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="ae-card-header"
      className={cn("flex flex-col gap-1.5 p-6", className)}
      {...props}
    />
  );
}

function AeCardTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      data-slot="ae-card-title"
      className={cn(
        "font-display text-xl font-semibold leading-snug tracking-wide text-cream",
        className
      )}
      {...props}
    />
  );
}

function AeCardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      data-slot="ae-card-description"
      className={cn("text-sm leading-relaxed text-muted-foreground", className)}
      {...props}
    />
  );
}

function AeCardContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="ae-card-content"
      className={cn("p-6 pt-0", className)}
      {...props}
    />
  );
}

function AeCardFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="ae-card-footer"
      className={cn("flex items-center p-6 pt-0", className)}
      {...props}
    />
  );
}

export {
  AeCard,
  AeCardHeader,
  AeCardTitle,
  AeCardDescription,
  AeCardContent,
  AeCardFooter,
};
