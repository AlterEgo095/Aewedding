/**
 * AE WEDDINGS — Micro-service temps réel (Socket.IO, port 3003)
 *
 * Diffuse les événements du tenant aux abonnés :
 *   - "rsvp:update"        { guest }       -> un invité a répondu (portail RSVP)
 *   - "invitation:update"  { invitation }  -> l'invitation a été régénérée / éditée
 *
 * Modèle de salons : room = "wedding:{weddingId}".
 *   - Les clients (dashboard, portail invité) émettent `join:wedding`.
 *   - Les route handlers Next.js notifient le service via HTTP interne
 *     POST :3004 /notify { room, event, payload } (localhost uniquement,
 *     JAMAIS exposé par la passerelle).
 *
 * NB : le listener Socket.IO utilise path "/" (imposé par Caddy) — il
 * intercepte donc toutes les requêtes de son port. Les notifications
 * serveur passent par un second listener HTTP dédié (:3004).
 *
 * Sécurité : ce service ne fait que relayer des payloads déjà filtrés par
 * les gardes multi-tenant de l'API Next — il n'expose aucune donnée lui-même.
 */

import { createServer } from "http";
import { Server } from "socket.io";

const PORT = 3003; // Socket.IO clients (via passerelle XTransformPort)
const NOTIFY_PORT = 3004; // Notifications internes Next -> service
const ROOM_RE = /^wedding:[\w:-]{1,64}$/;
const ALLOWED_EVENTS = new Set(["rsvp:update", "invitation:update"]);

/* ------------------------------------------------------------------ */
/* Socket.IO (clients navigateur)                                      */
/* ------------------------------------------------------------------ */

const httpServer = createServer();
const io = new Server(httpServer, {
  // DO NOT change the path: Caddy forwards via XTransformPort to this port.
  path: "/",
  cors: { origin: "*", methods: ["GET", "POST"] },
  pingTimeout: 60000,
  pingInterval: 25000,
});

io.on("connection", (socket) => {
  let currentRoom: string | null = null;

  socket.on("join:wedding", (data: { weddingId?: string }) => {
    const weddingId = typeof data?.weddingId === "string" ? data.weddingId : "";
    if (!/^[\w:-]{1,64}$/.test(weddingId)) {
      socket.emit("join:error", { error: "Identifiant de mariage invalide." });
      return;
    }

    // Un socket = un salon (le portail invité comme le dashboard ne suivent
    // qu'un seul mariage à la fois).
    if (currentRoom && currentRoom !== `wedding:${weddingId}`) {
      socket.leave(currentRoom);
    }
    currentRoom = `wedding:${weddingId}`;
    socket.join(currentRoom);
    socket.emit("joined:wedding", { weddingId });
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

    if (!body.room || !ROOM_RE.test(body.room)) {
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
