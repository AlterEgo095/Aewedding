/**
 * AE WEDDINGS — Protection CSRF « Double-Submit Cookie » (Étape 4)
 *
 * PRINCIPE (OWASP double-submit cookie) :
 *  1. Le middleware (src/middleware.ts) SÈME un token aléatoire dans un
 *     cookie `csrf-token` (lisible par le JS client : httpOnly=false) lors
 *     des navigations GET/HEAD qui n'en portent pas encore ;
 *  2. Le client joint CE MÊME token en header `x-csrf-token` sur toute
 *     requête mutante (intercepteur fetch : src/lib/csrf-client.ts) ;
 *  3. Le middleware (défense primaire) et les route handlers sensibles
 *     (défense en profondeur : src/lib/csrf-guard.ts) REFUSENT la requête
 *     (403) si header et cookie sont absents, vides ou DIFFÉRENTS.
 *
 * Un site tiers ne peut PAS poser ce cookie sur notre origine ni lire
 * notre cookie : il ne peut donc ni fabricer le header ni aligner les
 * deux valeurs → l'attaque CSRF est neutralisée (sans état serveur).
 *
 * ALLOWLIST (shouldEnforceCsrf) :
 *  - /api/chat       : SSE du Studio IA (flux long, client EventSource/fetch
 *                      stream — l'authentification par session + tenancy
 *                      reste appliquée DANS la route) ;
 *  - /api/m/…        : portail PUBLIC sans session (recherche d'invitation,
 *                      RSVP par token). Ces routes reposent sur une autre
 *                      forme de protection : résolution conjointe
 *                      (slug de mariage PUBLIÉ, token d'invité) + rate-limit
 *                      par IP — cf. src/lib/tenancy.ts et src/lib/rate-limit.ts.
 *
 * Ce module est PUR et sans import Node : il est importable par le
 * middleware (runtime Edge), les route handlers (Node) et les tests Vitest.
 */

/** Nom du cookie portant le token CSRF (lisible par le JS client). */
export const CSRF_COOKIE_NAME = "csrf-token";

/** Nom du header que le client doit joindre aux requêtes mutantes. */
export const CSRF_HEADER_NAME = "x-csrf-token";

/** Méthodes HTTP considérées comme mutantes (protégées). */
export const MUTATING_METHODS: ReadonlySet<string> = new Set([
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);

/**
 * Chemins EXEMPTÉS de la vérification CSRF — correspondance EXACTE. Chaque
 * entrée est documentée en tête de fichier (autre forme de protection ou
 * contrainte de transport).
 */
export const CSRF_EXEMPT_PATHS: readonly string[] = [
  // SSE du Studio IA : authentifiée par session + tenancy dans la route.
  // Correspondance EXACTE : /api/chatbot ou /api/chat/x restent protégés.
  "/api/chat",
];

/**
 * Préfixes de répertoires EXEMPTÉS (préfixe avec slash final — tout sous-
 * chemin du portail public est couvert).
 */
export const CSRF_EXEMPT_PREFIXES: readonly string[] = [
  // Portail public sans session : slug publié + token d'invité + rate-limit.
  "/api/m/",
];

/**
 * Génère un token CSRF (UUID v4 — globalThis.crypto, disponible en Edge
 * comme en Node 19+). ~122 bits d'entropie : l'énumération est impraticable.
 */
export function generateCsrfToken(): string {
  return crypto.randomUUID();
}

/**
 * Comparaison à temps constant (XOR cumulé) : évite de fuiter la position
 * du premier caractère diffèrent via la durée de comparaison.
 */
export function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Double-submit STRICT : cookie ET header présents, non vides et égaux.
 * @returns true si la requête est considérée comme légitime.
 */
export function verifyCsrf(
  cookieToken: string | undefined,
  headerToken: string | null | undefined
): boolean {
  if (!cookieToken || !headerToken) return false;
  return timingSafeEqualStr(cookieToken, headerToken);
}

/**
 * Décide si la vérification CSRF doit être appliquée à cette requête :
 * méthode mutante ET chemin hors allowlist.
 * @param pathname Chemin SANS query string (ex. "/api/weddings/abc/media").
 */
export function shouldEnforceCsrf(method: string, pathname: string): boolean {
  if (!MUTATING_METHODS.has(method.toUpperCase())) return false;
  if (CSRF_EXEMPT_PATHS.includes(pathname)) return false;
  return !CSRF_EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Verdict complet : cette requête doit-elle être BLOQUÉE ?
 * (mutante + hors allowlist + double-submit invalide). Utilisé par le
 * middleware et re-testé par les route handlers (défense en profondeur).
 */
export function enforceCsrf(
  method: string,
  pathname: string,
  cookieToken: string | undefined,
  headerToken: string | null | undefined
): boolean {
  return shouldEnforceCsrf(method, pathname) && !verifyCsrf(cookieToken, headerToken);
}

/**
 * Lit un cookie depuis l'en-tête brut `Cookie` d'un Request standard
 * (utilisable dans tout route handler, sans next/headers).
 * @returns la valeur décodée, ou undefined si le cookie est absent.
 */
export function readCookieFromRequest(
  request: Request,
  name: string
): string | undefined {
  const raw = request.headers.get("cookie");
  if (!raw) return undefined;
  for (const part of raw.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    const key = part.slice(0, separator).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(separator + 1).trim());
    }
  }
  return undefined;
}
