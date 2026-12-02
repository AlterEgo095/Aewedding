import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * AE WEDDINGS — Séparateurs
 *
 * - AeDivider        : hairline dorée dégradée (transparent → or → transparent)
 * - AeDividerOrnate  : hairline interrompue par un losange or central
 */
function AeDivider({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="separator"
      aria-hidden
      className={cn("gold-hairline w-full", className)}
      {...props}
    />
  );
}

function AeDividerOrnate({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="separator"
      aria-hidden
      className={cn("relative flex w-full items-center", className)}
      {...props}
    >
      <span className="gold-hairline flex-1" />
      <span className="mx-4 inline-block size-2 rotate-45 border border-gold/70 bg-gold/20" />
      <span className="gold-hairline flex-1" />
    </div>
  );
}

export { AeDivider, AeDividerOrnate };
