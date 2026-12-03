import { NextResponse, type NextRequest } from "next/server";

import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  MUTATING_METHODS,
  enforceCsrf,
  generateCsrfToken,
} from "@/lib/csrf";

/**
 * AE WEDDINGS — Middleware global (Étape 4 : protection CSRF)
 *
 * Deux rôles :
 *  1. SEME le cookie `csrf-token` (double-submit, httpOnly=false) sur les
 *     navigations GET/HEAD qui n'en portent pas encore — le client le lit
 *     ensuite pour joindre le header `x-csrf-token` ;
 *  2. REFUSE (403) toute requête mutante hors allowlist dont le header
 *     `x-csrf-token` ne correspond PAS au cookie `csrf-token`.
 *
 * La logique de décision est déportée dans src/lib/csrf.ts (pure, testée
 * par tests/csrf/csrf.test.ts) : ce middleware reste un adaptateur mince.
 *
 * NB : les réponses 403 sont volontairement génériques (aucun détail sur
 * la partie manquante) — aucune information exploitable pour un attaquant.
 */

export function middleware(request: NextRequest) {
  const cookieToken = request.cookies.get(CSRF_COOKIE_NAME)?.value;

  // ── 1. Enforcement des requêtes mutantes (hors allowlist) ──────────────
  if (MUTATING_METHODS.has(request.method)) {
    const headerToken = request.headers.get(CSRF_HEADER_NAME);
    if (
      enforceCsrf(
        request.method,
        request.nextUrl.pathname,
        cookieToken,
        headerToken
      )
    ) {
      return NextResponse.json(
        { error: "Requête refusée : jeton CSRF manquant ou invalide." },
        { status: 403 }
      );
    }
    return NextResponse.next();
  }

  // ── 2. Semis du cookie pour les navigations GET/HEAD ───────────────────
  // Le cookie est posé dès la PREMIÈRE page (login inclus) : toute requête
  // mutante suivante depuis ce navigateur disposera du token à joindre.
  if (!cookieToken) {
    const response = NextResponse.next();
    response.cookies.set({
      name: CSRF_COOKIE_NAME,
      value: generateCsrfToken(),
      httpOnly: false, // le client DOIT lire le cookie (double-submit)
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    });
    return response;
  }

  return NextResponse.next();
}

/*
 * Matcher large : pages + API. Exclusions :
 *  - _next/static, _next/image : assets immuables servis sans état ;
 *  - favicon / robots / sitemap : fichiers statiques publics.
 * Le passage sur chaque navigation GET est volontaire : c'est ce qui garantit
 * la présence du cookie AVANT le premier POST (login notamment).
 */
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)",
  ],
};
