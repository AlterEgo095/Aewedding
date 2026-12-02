import { db } from "@/lib/db";

/**
 * AE WEDDINGS — Garde multi-tenant (équivalent applicatif des policies RLS)
 *
 * SQLite ne supporte pas Row Level Security : l'isolation stricte des
 * données par wedding_id est garantie ici, en un point unique.
 *
 * RÈGLE ABSOLUE : toute route API qui lit ou écrit des données métier
 * (Guest, Invitation, AiMessage, Wedding) DOIT appeler
 * assertWeddingAccess(userId, weddingId) AVANT la requête Prisma.
 * Une route qui n'utilise pas ce garde est une faille de sécurité.
 */

export type WeddingRole = "owner" | "planner" | "observer";

export type WeddingMembership = {
  id: string;
  weddingId: string;
  userId: string;
  role: string;
};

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

/**
 * Vérifie que l'utilisateur est membre du mariage.
 * @throws ApiError 403 si l'utilisateur n'est pas membre du tenant.
 */
export async function assertWeddingAccess(
  userId: string,
  weddingId: string
): Promise<WeddingMembership> {
  const membership = await db.weddingMember.findUnique({
    where: { weddingId_userId: { weddingId, userId } },
  });

  if (!membership) {
    throw new ApiError(403, "Accès refusé à ce mariage.");
  }
  return membership;
}

/** Variante lecture seule (observer autorisé) — même garde, sémantique explicite. */
export function assertWeddingRead(
  userId: string,
  weddingId: string
): Promise<WeddingMembership> {
  return assertWeddingAccess(userId, weddingId);
}

/** Variante écriture (owner / planner uniquement). */
export async function assertWeddingWrite(
  userId: string,
  weddingId: string
): Promise<WeddingMembership> {
  const membership = await assertWeddingAccess(userId, weddingId);
  if (membership.role === "observer") {
    throw new ApiError(
      403,
      "Votre rôle sur ce mariage ne permet pas les modifications."
    );
  }
  return membership;
}

/** Liste des mariages accessibles à un utilisateur (tous tenants confondus). */
export async function listAccessibleWeddings(userId: string) {
  return db.wedding.findMany({
    where: { members: { some: { userId } } },
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { guests: true, invitations: true } },
    },
  });
}

/** Génère un slug d'URL pour le portail invité (ex. "jeanne-laurent-a3f9"). */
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
