"use client";

import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME, MUTATING_METHODS } from "@/lib/csrf";

/**
 * AE WEDDINGS — Intercepteur fetch client pour le CSRF (Étape 4)
 *
 * Side effect : installe UNE fois un patch autour de window.fetch qui joint
 * automatiquement le header `x-csrf-token` (valeur du cookie `csrf-token`)
 * à toute requête mutante same-origin. AUCUN composant n'a besoin d'être
 * modifié : tous les fetch existants (dashboard, galerie, paramètres, RSVP,
 * Studio IA…) sont instrumentés par ce point unique.
 *
 * Le serveur (middleware + route handlers) exige la correspondance
 * header ↔ cookie : sans ce patch, les requêtes mutantes recevraient un 403.
 *
 * Installé par le composant <CsrfProvider /> monté dans le layout racine.
 */

/** Lit le token CSRF depuis document.cookie (cookie non-httpOnly par design). */
export function readCsrfCookie(): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${CSRF_COOKIE_NAME}=`;
  const entry = document.cookie
    .split("; ")
    .find((row) => row.startsWith(prefix));
  if (!entry) return null;
  return decodeURIComponent(entry.slice(prefix.length));
}

let installed = false;

/** Installe l'intercepteur (idempotent : une seule fois par onglet). */
export function installCsrfFetchInterceptor(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = (
      init?.method ??
      (input instanceof Request ? input.method : "GET")
    ).toUpperCase();

    if (MUTATING_METHODS.has(method)) {
      const token = readCsrfCookie();
      if (token) {
        // Hérite des headers existants (Request ou init) sans les écraser :
        // seuls les champs explicitement fournis dans init sont prioritaires.
        const headers = new Headers(
          init?.headers ?? (input instanceof Request ? input.headers : undefined)
        );
        if (!headers.has(CSRF_HEADER_NAME)) {
          headers.set(CSRF_HEADER_NAME, token);
        }
        return originalFetch(input, { ...init, headers });
      }
    }
    return originalFetch(input, init);
  };
}
