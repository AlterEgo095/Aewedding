import crypto from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";

import { db } from "@/lib/db";

/**
 * AE WEDDINGS — Authentification serveur
 *
 * - Mots de passe : scrypt (Node crypto), sel aléatoire 16 octets,
 *   comparaison en temps constant (timingSafeEqual). Version ASYNCHRONE
 *   (scrypt est coûteux en CPU : bloquer l'event loop dégraderait toutes
 *   les requêtes en parallèle).
 * - Sessions : stockées en base (table Session, révocables), exposées
 *   au client via un cookie `ae_session` httpOnly + SameSite Lax. Les
 *   sessions expirées sont purgées de manière opportuniste.
 * - Le hash du mot de passe n'est JAMAIS sérialisé vers le client
 *   (voir publicUser()).
 */

const SESSION_COOKIE = "ae_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours
const SCRYPT_KEYLEN = 64;

/** scrypt promisifié — n'occupe pas l'event loop pendant la dérivation. */
const scryptAsync = promisify(crypto.scrypt) as (
  password: string,
  salt: string,
  keylen: number
) => Promise<Buffer>;

/** Shape utilisateur sûr pour le client (sans passwordHash). */
export type PublicUser = {
  id: string;
  email: string;
  name: string | null;
  /** Rôle plateforme : "user" | "manager" | "super_admin". */
  role: string;
};

export function publicUser(user: {
  id: string;
  email: string;
  name: string | null;
  role: string;
}): PublicUser {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

/** Hash un mot de passe -> "salt:hash" (hex). */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN);
  return `${salt}:${derived.toString("hex")}`;
}

/** Vérifie un mot de passe contre un hash "salt:hash" (temps constant). */
export async function verifyPassword(
  password: string,
  stored: string
): Promise<boolean> {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;

  const expected = Buffer.from(hash, "hex");
  const candidate = await scryptAsync(password, salt, SCRYPT_KEYLEN);

  return (
    candidate.length === expected.length &&
    crypto.timingSafeEqual(candidate, expected)
  );
}

/** Crée une session en base et pose le cookie httpOnly. */
export async function createSession(userId: string): Promise<void> {
  // Purge opportuniste des sessions expirées (table bornée, coût nul).
  await db.session
    .deleteMany({ where: { expiresAt: { lt: new Date() } } })
    .catch(() => undefined);

  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const session = await db.session.create({
    data: { userId, expiresAt },
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, session.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

/**
 * Lit le cookie de session et renvoie l'utilisateur associé,
 * ou null (session absente / expirée / révoquée).
 */
export async function getSessionUser(): Promise<PublicUser | null> {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE)?.value;
  if (!sessionId) return null;

  const session = await db.session.findUnique({
    where: { id: sessionId },
    include: { user: true },
  });
  if (!session) return null;

  if (session.expiresAt.getTime() < Date.now()) {
    // Session expirée : nettoyage best-effort
    await db.session
      .delete({ where: { id: session.id } })
      .catch(() => undefined);
    return null;
  }

  return publicUser(session.user);
}

/** Révoque la session courante (base + cookie). */
export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE)?.value;

  if (sessionId) {
    await db.session
      .delete({ where: { id: sessionId } })
      .catch(() => undefined);
  }
  cookieStore.delete(SESSION_COOKIE);
}
