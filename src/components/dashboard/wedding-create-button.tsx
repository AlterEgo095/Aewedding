"use client";

import * as React from "react";
import { Plus } from "lucide-react";

import { AeButton, type AeButtonProps } from "@/components/ae/ae-button";
import { WeddingCreateDialog } from "@/components/dashboard/wedding-create-dialog";

/**
 * AE WEDDINGS — Bouton déclencheur de création de mariage
 * Îlot client réutilisable depuis la page d'accueil (serveur).
 */
export function WeddingCreateButton({
  label = "Nouveau mariage",
  variant = "primary",
  size = "lg",
  className,
}: {
  label?: string;
} & Pick<AeButtonProps, "variant" | "size" | "className">) {
  const [open, setOpen] = React.useState(false);

  return (
    <>
      <AeButton variant={variant} size={size} className={className} onClick={() => setOpen(true)}>
        <Plus aria-hidden />
        {label}
      </AeButton>
      <WeddingCreateDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
