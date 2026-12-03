"use client";

import { useEffect } from "react";

import { installCsrfFetchInterceptor } from "@/lib/csrf-client";

/**
 * AE WEDDINGS — Provider CSRF (Étape 4)
 *
 * Composant client transparent monté dans le layout RACINE : installe une
 * seule fois l'intercepteur fetch qui joint le header `x-csrf-token` aux
 * requêtes mutantes (pattern double-submit cookie). Sans lui, le middleware
 * CSRF refuse toute mutation depuis le navigateur (403).
 *
 * Il ne rend RIEN — son unique rôle est le side effect d'installation.
 */
export function CsrfProvider() {
  useEffect(() => {
    installCsrfFetchInterceptor();
  }, []);

  return null;
}
