import { db } from "@/lib/db";
import { getSessionUser, type PublicUser } from "@/lib/auth";

/**
 * AE WEDDINGS — Couche d'isolation multi-tenant (ÉQUIVALENT RLS)
 *
 * SQLite ne supporte pas Row Level Security : l'isolation stricte des données
 * par wedding_id est garantie ICI, en un point unique. Chaque politique de la
 * matrice (documentée dans prisma/schema.prisma) correspond à un garde
 * exporté par ce module.
 *
 * RÈGLE ABSOLUE : toute route API qui lit ou écrit des données métier
 * (Guest, Invitation, Media, ProgramEvent, AiMessage, Wedding) DOIT appeler
 * l'un des gardes ci-dessous AVANT la requête Prisma. Une route qui n'utilise
 * pas ces gardes est une faille de sécurité.
 *
 * RÉSUMÉ DES POLITIQUES :
 *  · requireSuperAdmin()            → rôle plateforme super_admin uniquement
 *  · assertWeddingAccess(userId,id) → membre du tenant (ou super_admin bypass)
 *  · assertWeddingRole(userId,id,·) → membre avec niveau de rôle minimal
 *  · assertWeddingWrite(userId,id)  → owner | planner (observer exclu)
 *  · getPublishedWeddingBySlug(·)   → public : publié + non suspendu (404 sinon)
 *  · getGuestBySlugAndToken(·,·)    → public : token vérifié contre le slug
 */

// ─────────────────────────────────────────────────────────────────────────────
// Types & constantes
// ─────────────────────────────────────────────────────────────────────────────

export type WeddingRole = "owner" | "planner" | "observer";

/** Rôle PLATEFORME global (users.role). */
export type PlatformRole = "user" | "manager" | "super_admin";

export type WeddingMembership = {
  id: string;
  weddingId: string;
  userId: string;
  role: string;
};

/**
 * Hiérarchie des niveaux d'accès tenant. Le super_admin (bypass) est au-dessus
 * de tout : il "reprend la main" sur n'importe quel mariage (modération).
 */
const ROLE_RANK: Record<string, number> = {
  observer: 1,
  planner: 2,
  owner: 3,
  super_admin: 4,
};

/**
 * Filtre de publication : condition que TOUTE lecture publique doit appliquer.
 * Un mariage brouillon ou suspendu n'existe pas pour l'extérieur (404).
 */
export const PUBLISHED_FILTER = {
  status: "published",
  suspendedAt: null,
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// Erreur transportable
// ─────────────────────────────────────────────────────────────────────────────

/** Erreur HTTP transportable vers les route handlers. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Politique 1 — Rôle plateforme
// ─────────────────────────────────────────────────────────────────────────────

/** Renvoie l'utilisateur de la session courante ou lève 401. */
export async function requireSessionUser(): Promise<PublicUser> {
  const user = await getSessionUser();
  if (!user) throw new ApiError(401, "Authentification requise.");
  return user;
}

/**
 * Politique SUPER ADMIN : accès total à la plateforme (dashboard global,
 * création de mariages, assignment des gestionnaires, suspension).
 * @throws ApiError 401 (non authentifié) / 403 (rôle insuffisant).
 */
export async function requireSuperAdmin(): Promise<PublicUser> {
  const user = await requireSessionUser();
  if (user.role !== "super_admin") {
    throw new ApiError(403, "Accès réservé au Super Admin.");
  }
  return user;
}

// ─────────────────────────────────────────────────────────────────────────────
// Politique 2 & 3 — Accès tenant (weddings + tables métier enfants)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Vérifie que l'utilisateur est membre du mariage (table wedding_members).
 * Le super_admin passe toujours (bypass modération : "reprendre la main").
 * @throws ApiError 403 si l'utilisateur n'est pas membre du tenant.
 */
export async function assertWeddingAccess(
  userId: string,
  weddingId: string
): Promise<WeddingMembership> {
  // Bypass plateforme : le super_admin n'a pas besoin d'être membre.
  const platformUser = await db.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  if (platformUser?.role === "super_admin") {
    return { id: "platform-bypass", weddingId, userId, role: "super_admin" };
  }

  const membership = await db.weddingMember.findUnique({
    where: { weddingId_userId: { weddingId, userId } },
  });

  if (!membership) {
    throw new ApiError(403, "Accès refusé à ce mariage.");
  }
  return membership;
}

/**
 * Variante à niveau de rôle minimal (observer < planner < owner < super_admin).
 * Ex. : publication → "planner" ; révocation d'un gestionnaire → "owner".
 * @throws ApiError 403 si le rôle du membre est insuffisant.
 */
export async function assertWeddingRole(
  userId: string,
  weddingId: string,
  minRole: WeddingRole
): Promise<WeddingMembership> {
  const membership = await assertWeddingAccess(userId, weddingId);
  if ((ROLE_RANK[membership.role] ?? 0) < ROLE_RANK[minRole]) {
    throw new ApiError(
      403,
      `Rôle insuffisant : opération réservée aux membres « ${minRole} » et au-dessus.`
    );
  }
  return membership;
}

/** Variante lecture seule (observer autorisé) — sémantique explicite. */
export function assertWeddingRead(
  userId: string,
  weddingId: string
): Promise<WeddingMembership> {
  return assertWeddingAccess(userId, weddingId);
}

/** Variante écriture (owner / planner uniquement — observer exclu). */
export async function assertWeddingWrite(
  userId: string,
  weddingId: string
): Promise<WeddingMembership> {
  return assertWeddingRole(userId, weddingId, "planner");
}

// ─────────────────────────────────────────────────────────────────────────────
// Listes de mariages par périmètre (dashboard manager vs dashboard global)
// ─────────────────────────────────────────────────────────────────────────────

/** Périmètre GESTIONNAIRE : uniquement les mariages dont il est membre. */
export async function listAccessibleWeddings(userId: string) {
  return db.wedding.findMany({
    where: { members: { some: { userId } } },
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { guests: true, invitations: true } },
    },
  });
}

/** Périmètre SUPER ADMIN : tous les mariages de la plateforme. */
export async function listAllWeddingsForAdmin() {
  return db.wedding.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      owner: { select: { id: true, email: true, name: true } },
      // Uniquement les memberships du gestionnaire désigné : permet de
      // distinguer "gestionnaire actif" de "gestionnaire révoqué".
      members: { where: { role: "owner" }, select: { userId: true } },
      _count: { select: { guests: true, media: true, program: true } },
    },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Politique 4 — Accès PUBLIC sans compte (portail invité, lecture seule)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Normalisation d'un nom pour la recherche publique : minuscules, accents
 * supprimés (NFD -> diacritiques retirés), espaces compactés. Appliquée
 * aux DEUX côtés (requête et noms en base) pour que « CléMENCE »,
 * "clemence" et "  Clémence  " se retrouvent.
 */
export function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Site public /m/[slug] : renvoie le mariage UNIQUEMENT s'il est publié et
 * non suspendu. Sinon null → la route répond 404 (le brouillon n'existe pas).
 */
export async function getPublishedWeddingBySlug(slug: string) {
  return db.wedding.findFirst({
    where: { slug, ...PUBLISHED_FILTER },
    include: {
      coverMedia: true,
      media: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
      program: { orderBy: [{ time: "asc" }, { sortOrder: "asc" }] },
      // Phase 5 : booléen "a des invités" (jamais le nombre exact —
      // minimisation des données publiques) pour conditionner le bloc
      // de recherche d'invitation.
      _count: { select: { guests: true } },
    },
  });
}

/**
 * RSVP sans compte /m/[slug]/invitation/[token] : le token est résolu
 * ENSEMBLE avec le slug du mariage — un token émis pour un autre mariage est
 * donc inutilisable ici (protection contre l'énumération inter-tenants).
 * Le mariage doit être publié et non suspendu.
 */
export async function getGuestBySlugAndToken(slug: string, token: string) {
  if (!token || token.length < 10) return null; // jette les probes triviales
  return db.guest.findFirst({
    where: {
      guestToken: token,
      wedding: { slug, ...PUBLISHED_FILTER },
    },
    include: { wedding: { include: { coverMedia: true } } },
  });
}

/**
 * Phase 5 — findGuestByName : recherche publique d'invitation par nom.
 *
 * Garde : le mariage doit être publié et non suspendu, sinon ApiError 404
 * (aucune fuite d'existence, cohérente avec /m/[slug]).
 *
 * Confidentialité : ne renvoie QUE le nom et le guestToken (clé de l'URL
 * d'invitation personnelle) — jamais email, statut RSVP, régime ou numéro
 * de table. La correspondance est insensible à la casse et aux accents
 * (SQLite n'offre pas de collation adaptée : normalisation JS des deux côtés).
 *
 * Anti-énumération : la route appelante applique un rate-limit strict par IP
 * et une longueur minimale de 2 caractères validée par Zod.
 */
export async function findGuestInvitationBySlugAndName(
  slug: string,
  rawName: string,
  limit = 6
): Promise<{ name: string; guestToken: string }[]> {
  const wedding = await db.wedding.findFirst({
    where: { slug, ...PUBLISHED_FILTER },
    select: { id: true },
  });
  if (!wedding) throw new ApiError(404, "Site introuvable.");

  const needle = normalizeName(rawName);
  if (needle.length < 2) return [];

  // Charge minimaliste : uniquement nom + token du tenant courant.
  const guests = await db.guest.findMany({
    where: { weddingId: wedding.id },
    select: { name: true, guestToken: true },
    orderBy: [{ createdAt: "asc" }],
  });

  return guests
    .filter((guest) => normalizeName(guest.name).includes(needle))
    .slice(0, limit);
}

// ─────────────────────────────────────────────────────────────────────────────
// Utilitaires
// ─────────────────────────────────────────────────────────────────────────────

/** Génère un slug d'URL pour le portail invité (ex. "marie-jean-a3f9"). */
export function slugify(text: string): string {
  const base = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 48);

  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || "mariage"}-${suffix}`;
}
