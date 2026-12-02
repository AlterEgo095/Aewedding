/**
 * AE WEDDINGS — Rate limiting mémoire (anti brute-force auth)
 *
 * Fenêtre glissante simple en mémoire locale (conforme à la politique
 * de cache de l'environnement : pas de Redis externe). Suffisant pour
 * une instance ; à migrer vers un store partagé en cas de scaling.
 */

const buckets = new Map<string, { count: number; resetAt: number }>();

/** Nettoie périodiquement les buckets expirés (évite la fuite mémoire). */
function sweep(now: number) {
  if (buckets.size < 256) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt < now) buckets.delete(key);
  }
}

/**
 * @returns true si la requête est autorisée, false si la limite est atteinte.
 */
export function rateLimit(
  key: string,
  limit = 10,
  windowMs = 60_000
): boolean {
  const now = Date.now();
  sweep(now);

  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }

  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

/** Clé de rate-limit par IP (derrière un proxy : x-forwarded-for). */
export function clientKey(request: Request, scope: string): string {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  return `${scope}:${ip}`;
}
