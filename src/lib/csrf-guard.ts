import { ApiError } from "@/lib/tenancy";

import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  enforceCsrf,
  readCookieFromRequest,
} from "@/lib/csrf";

/**
 * AE WEDDINGS — Garde CSRF des route handlers (défense en profondeur, Étape 4)
 *
 * Le middleware Next (src/middleware.ts) refuse déjà toute requête mutante
 * invalide AVANT le route handler. Ce garde ré-applique la même vérification
 * DANS les handlers sensibles : si le middleware est désactivé, contourné ou
 * mal configuré (erreur de matcher, régression), la faille ne s'ouvre pas.
 *
 * USAGE dans un handler mutant :
 *
 *   export async function POST(request: Request) {
 *     assertCsrf(request);           // lève ApiError 403 si invalide
 *     const user = await requireUser();
 *     …
 *   }
 *
 * Les routes de l'allowlist (SSE /api/chat, portail public /api/m/…) ne
 * doivent PAS appeler ce garde : shouldEnforceCsrf y renvoie déjà false —
 * l'appel y serait un no-op, mais on l'omet pour la lisibilité.
 *
 * NB : ce module est côté Node uniquement (il importe ApiError → tenancy →
 * Prisma). Le middleware Edge importe directement src/lib/csrf.ts.
 */

/**
 * Vérifie le double-submit cookie/header sur une requête mutante hors
 * allowlist. @throws ApiError 403 si le jeton est manquant ou invalide.
 */
export function assertCsrf(request: Request): void {
  const pathname = new URL(request.url).pathname;
  const cookieToken = readCookieFromRequest(request, CSRF_COOKIE_NAME);
  const headerToken = request.headers.get(CSRF_HEADER_NAME);
  if (enforceCsrf(request.method, pathname, cookieToken, headerToken)) {
    throw new ApiError(403, "Requête refusée : jeton CSRF manquant ou invalide.");
  }
}
