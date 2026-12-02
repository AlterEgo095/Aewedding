"use client";

import * as React from "react";

import { useToast } from "@/hooks/use-toast";
import { useAuthStore } from "@/stores/auth-store";

import { AeButton, type AeButtonProps } from "./ae-button";

/**
 * AE WEDDINGS — Bouton CTA sensible à l'authentification
 *
 * - Non connecté : ouvre la modale d'authentification (mode login/register).
 * - Connecté     : toast informatif (le tableau de bord arrive en Phase 3).
 */
export interface AuthCtaProps extends Omit<AeButtonProps, "asChild"> {
  /** Onglet à ouvrir dans la modale si l'utilisateur n'est pas connecté */
  mode?: "login" | "register";
}

export function AuthCta({
  mode = "register",
  onClick,
  ...props
}: AuthCtaProps) {
  const status = useAuthStore((s) => s.status);
  const openDialog = useAuthStore((s) => s.openDialog);
  const { toast } = useToast();

  return (
    <AeButton
      {...props}
      onClick={(event) => {
        onClick?.(event);
        if (status === "loading") return;
        if (status === "authenticated") {
          toast({
            title: "Espace mariage",
            description:
              "Votre tableau de bord complet arrive en Phase 3 (chat IA, invités, RSVP).",
          });
          return;
        }
        openDialog(mode);
      }}
    />
  );
}
