import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/**
 * AE WEDDINGS — Badge "Royal Tech"
 * Étiquettes courtes (eyebrow, statuts, chips de capacités IA).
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
