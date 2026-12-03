/**
 * AE WEDDINGS — Pont vers le micro-service temps réel (serveur uniquement)
 *
 * Les route handlers notifient les clients abonnés (dashboard, portail
 * invité) via un appel HTTP interne vers le service Socket.IO (listener
 * de notification :3004). L'appel est "fire-and-forget" : une
 * indisponibilité du service temps réel ne doit JAMAIS faire échouer la
 * mutation métier — l'UI se resynchronise au prochain chargement de page.
 *
 * Deux familles de salons (modèle à capacité) :
 *   - wedding:{weddingId} : dashboard — le weddingId n'est exposé que sur
 *     des pages authentifiées ;
 *   - guest:{guestToken}  : portail d'UN invité — le token UUID personnel
 *     est la capacité d'accès (chaque invité ne reçoit que ses événements).
 */

// Sandbox / dev local : app et service cohabitent sur l'hôte → 127.0.0.1.
// Production Docker : conteneurs distincts du même réseau compose —
// docker-compose.yml définit REALTIME_NOTIFY_URL=http://realtime:3004/notify.
const REALTIME_NOTIFY_URL =
  process.env.REALTIME_NOTIFY_URL || "http://127.0.0.1:3004/notify";

export type RealtimeEvent =
  | "rsvp:update"
  | "invitation:update";

/** Émet un événement vers un salon arbitraire (déjà validé côté service). */
function emitToRoom(room: string, event: RealtimeEvent, payload: unknown): void {
  void fetch(REALTIME_NOTIFY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ room, event, payload }),
    signal: AbortSignal.timeout(3000),
  }).catch(() => {
    // Best effort : le service temps réel peut être arrêté en dev.
  });
}

/**
 * Diffuse un événement dans le salon dashboard `wedding:{weddingId}`.
 * @param payload Déjà sérialisable JSON et minimal (jamais d'email ni de
 *                token : le dashboard fusionne par identifiant).
 */
export function notifyWeddingRoom(
  weddingId: string,
  event: RealtimeEvent,
  payload: unknown
): void {
  emitToRoom(`wedding:${weddingId}`, event, payload);
}

/**
 * Diffuse un événement dans le salon personnel d'un invité
 * `guest:{guestToken}` — seuls ce portail et ses autres onglets le reçoivent.
 */
export function notifyGuestRoom(
  guestToken: string,
  event: RealtimeEvent,
  payload: unknown
): void {
  emitToRoom(`guest:${guestToken}`, event, payload);
}
