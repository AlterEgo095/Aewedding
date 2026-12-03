/**
 * AE WEDDINGS — Micro-service temps réel (Socket.IO, port 3003)
 *
 * Diffuse les événements du tenant aux abonnés :
 *   - "rsvp:update"        { guest }       -> un invité a répondu (portail RSVP)
 *   - "invitation:update"  { invitation }  -> l'invitation a été régénérée / éditée
 *
 * Modèle de salons à capacité (capability-based) :
 *   - "wedding:{weddingId}" — réservé au dashboard. Le weddingId n'est
 *     JAMAIS exposé publiquement (pages authentifiées uniquement), donc
 *     seuls les membres du tenant peuvent rejoindre ce salon.
 *   - "guest:{guestToken}"  — réservé au portail d'UN invité. Le token
 *     UUID personnel (présent dans l'URL du portail) sert de capacité :
 *     un socket ne peut rejoindre que le salon du token qu'il détient.
 *
 *   Un socket ne rejoint qu'UN SEUL salon à la fois.
 *
 * NB : le listener Socket.IO utilise path "/" (imposé par Caddy) — il
 * intercepte donc toutes les requêtes de son port. Les notifications
 * serveur passent par un second listener HTTP dédié (:3004).
 *
 * Sécurité : ce service ne fait que relayer des payloads déjà filtrés par
 * les gardes multi-tenant de l'API Next — aucune donnée transversale n'y
 * transite (ni email, ni token, ni données d'autres invités).
 */

import { createServer } from "http";
import { Server } from "socket.io";

const PORT = 3003; // Socket.IO clients (via passerelle XTransformPort)
const NOTIFY_PORT = 3004; // Notifications internes Next -> service
// Path Socket.IO : "/" par défaut — imposé par la passerelle Caddy du
// sandbox (XTransformPort ne réécrit pas le chemin). En production Docker,
// Nginx proxyfie /socket.io → ce conteneur SANS réécriture : le compose
// définit alors REALTIME_SOCKET_PATH=/socket.io/ pour rester aligné.
const SOCKET_PATH = process.env.REALTIME_SOCKET_PATH || "/";
const WEDDING_ROOM_RE = /^wedding:[\w:-]{1,64}$/;
const GUEST_ROOM_RE = /^guest:[0-9a-fA-F-]{36}$/; // capacité = token UUID
const ALLOWED_EVENTS = new Set(["rsvp:update", "invitation:update"]);

/* ------------------------------------------------------------------ */
/* Socket.IO (clients navigateur)                                      */
/* ------------------------------------------------------------------ */

const httpServer = createServer();
const io = new Server(httpServer, {
  // Path issu de REALTIME_SOCKET_PATH (défaut "/" — cf. commentaire ci-dessus).
  path: SOCKET_PATH,
  cors: { origin: "*", methods: ["GET", "POST"] },
  pingTimeout: 60000,
  pingInterval: 25000,
});

io.on("connection", (socket) => {
  let currentRoom: string | null = null;

  /** Quitte le salon courant si le socket en change. */
  const switchRoom = (nextRoom: string) => {
    if (currentRoom && currentRoom !== nextRoom) socket.leave(currentRoom);
    currentRoom = nextRoom;
    socket.join(nextRoom);
  };

  // Dashboard : le weddingId ne figure que sur des pages authentifiées.
  socket.on("join:wedding", (data: { weddingId?: string }) => {
    const weddingId = typeof data?.weddingId === "string" ? data.weddingId : "";
    if (!/^[\w:-]{1,64}$/.test(weddingId)) {
      socket.emit("join:error", { error: "Identifiant de mariage invalide." });
      return;
    }
    switchRoom(`wedding:${weddingId}`);
    socket.emit("joined:wedding", { weddingId });
  });

  // Portail invité : le token UUID personnel EST la capacité d'accès.
  socket.on("join:guest", (data: { token?: string }) => {
    const token = typeof data?.token === "string" ? data.token : "";
    if (!/^[0-9a-fA-F-]{36}$/.test(token)) {
      socket.emit("join:error", { error: "Token d'invitation invalide." });
      return;
    }
    switchRoom(`guest:${token}`);
    socket.emit("joined:guest", { token });
  });

  socket.on("error", (error) => {
    console.error(`[realtime] socket error (${socket.id}):`, error);
  });
});

/* ------------------------------------------------------------------ */
/* Notifications internes (route handlers Next.js)                     */
/* ------------------------------------------------------------------ */

const notifyServer = createServer(async (req, res) => {
  if (req.method !== "POST" || !req.url?.startsWith("/notify")) {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", service: "ae-realtime" }));
    return;
  }

  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf-8")) as {
      room?: string;
      event?: string;
      payload?: unknown;
    };

    if (!body.room || (!WEDDING_ROOM_RE.test(body.room) && !GUEST_ROOM_RE.test(body.room))) {
      res.writeHead(400).end("invalid room");
      return;
    }
    if (!body.event || !ALLOWED_EVENTS.has(body.event)) {
      res.writeHead(400).end("invalid event");
      return;
    }

    io.to(body.room).emit(body.event, body.payload ?? null);
    res.writeHead(204).end();
  } catch {
    res.writeHead(400).end("bad request");
  }
});

httpServer.listen(PORT, () => {
  console.log(`[realtime] Socket.IO client listener on :${PORT}`);
});

notifyServer.listen(NOTIFY_PORT, () => {
  console.log(`[realtime] internal notify listener on :${NOTIFY_PORT}`);
});

process.on("SIGTERM", () => {
  httpServer.close(() => process.exit(0));
  notifyServer.close(() => process.exit(0));
});
process.on("SIGINT", () => {
  httpServer.close(() => process.exit(0));
  notifyServer.close(() => process.exit(0));
});
