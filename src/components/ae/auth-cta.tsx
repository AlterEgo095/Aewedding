"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { useAuthStore } from "@/stores/auth-store";

import { AeButton, type AeButtonProps } from "./ae-button";

/**
 * AE WEDDINGS — Bouton CTA sensible à l'authentification
 *
 * - Non connecté : ouvre la modale d'authentification (mode login/register).
 * - Connecté     : navigation directe vers le tableau de bord.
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
  const router = useRouter();

  return (
    <AeButton
      {...props}
      onClick={(event) => {
        onClick?.(event);
        if (status === "loading") return;
        if (status === "authenticated") {
          router.push("/dashboard");
          return;
        }
        openDialog(mode);
      }}
    />
  );
}
