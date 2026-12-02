/**
 * AE WEDDINGS — Pont vers le micro-service temps réel (serveur uniquement)
 *
 * Les route handlers notifient les clients abonnés (dashboard, portail
 * invité) via un appel HTTP interne vers le service Socket.IO (:3003).
 * L'appel est "fire-and-forget" : une indisponibilité du service temps
 * réel ne doit JAMAIS faire échouer la mutation métier — l'UI se
 * resynchronise au prochain chargement de page.
 */

const REALTIME_NOTIFY_URL = "http://127.0.0.1:3004/notify";

export type RealtimeEvent =
  | "rsvp:update"
  | "invitation:update";

/**
 * Diffuse un événement dans le salon `wedding:{weddingId}`.
 * @param payload Déjà sérialisable JSON (DTO filtrés côté API).
 */
export function notifyWeddingRoom(
  weddingId: string,
  event: RealtimeEvent,
  payload: unknown
): void {
  void fetch(REALTIME_NOTIFY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      room: `wedding:${weddingId}`,
      event,
      payload,
    }),
    signal: AbortSignal.timeout(3000),
  }).catch(() => {
    // Best effort : le service temps réel peut être arrêté en dev.
  });
}
