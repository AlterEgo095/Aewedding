/**
 * AE WEDDINGS — Point d'entrée temps réel côté navigateur (Socket.IO).
 *
 * Production VPS : défaut "/socket.io" — Nginx proxifie ce chemin vers le
 * conteneur realtime:3003 sans réécriture (cf.
 * nginx/templates/ae-weddings.conf.template, bloc `location /socket.io`),
 * le service écoute alors sur le même path (REALTIME_SOCKET_PATH du compose).
 * Aucune configuration nécessaire.
 *
 * Sandbox / dev local : la passerelle Caddy n'expose qu'un seul port — le
 * service est joint via la query XTransformPort. Définir dans .env.local
 * (jamais commité) :
 *   NEXT_PUBLIC_REALTIME_URL=/?XTransformPort=3003
 *
 * NB : variable NEXT_PUBLIC → inlinée à la COMPILATION du bundle client ;
 * sa modification exige un redémarrage du dev server / un rebuild.
 */
export const REALTIME_URL = process.env.NEXT_PUBLIC_REALTIME_URL || "/socket.io";
