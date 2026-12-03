import crypto from "node:crypto";
import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
import { assertCsrf } from "@/lib/csrf-guard";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import {
  apiErrorResponse,
  toAdminWeddingDTO,
} from "@/lib/api-helpers";
import { ApiError, requireSuperAdmin } from "@/lib/tenancy";
import { adminAssignManagerSchema, zodFieldErrors } from "@/lib/validators";

/**
 * AE WEDDINGS — Back-office Super Admin : gestion du gestionnaire d'un tenant
 *
 * POST   /api/admin/weddings/[weddingId]/manager
 *        Assigner (ou remplacer) le gestionnaire : le compte est créé si
 *        nécessaire, l'ancien propriétaire est révoqué, le nouveau devient
 *        membre "owner" du mariage. Garde : requireSuperAdmin.
 * DELETE /api/admin/weddings/[weddingId]/manager
 *        Révoquer le gestionnaire actuel : sa membership "owner" est
 *        supprimée (plus aucun accès au tenant). Garde : requireSuperAdmin.
 *
 * Toutes les opérations sont atomiques (transaction SQLite).
 */

function generateTemporaryPassword(): string {
  return `Ae-${crypto.randomBytes(9).toString("base64url")}`;
}

/** Charge le mariage et sérialise dans un format commun aux deux méthodes. */
async function loadWeddingDTO(weddingId: string) {
  const wedding = await db.wedding.findUnique({
    where: { id: weddingId },
    include: {
      owner: { select: { id: true, email: true, name: true } },
      members: { where: { role: "owner" }, select: { userId: true } },
      _count: { select: { guests: true, media: true, program: true } },
    },
  });
  if (!wedding) throw new ApiError(404, "Mariage introuvable.");
  return toAdminWeddingDTO(wedding);
}

/* ------------------------------------------------------------------ */
/* POST — assigner / remplacer le gestionnaire                          */
/* ------------------------------------------------------------------ */

export async function POST(
  request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    assertCsrf(request);
    await requireSuperAdmin();

    if (!rateLimit(clientKey(request, "admin-assign-manager"), 12, 60_000)) {
      return NextResponse.json(
        { error: "Trop de requêtes. Réessayez dans une minute." },
        { status: 429 }
      );
    }

    const { weddingId } = await params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = adminAssignManagerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Données invalides.",
          fieldErrors: zodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const { managerEmail, managerName, managerPassword } = parsed.data;
    const email = managerEmail.toLowerCase().trim();

    const result = await db.$transaction(async (tx) => {
      const wedding = await tx.wedding.findUnique({
        where: { id: weddingId },
        select: { id: true, name: true },
      });
      if (!wedding) throw new ApiError(404, "Mariage introuvable.");

      // 1) Compte gestionnaire : existant ou créé à la volée.
      let manager = await tx.user.findUnique({ where: { email } });
      let temporaryPassword: string | null = null;
      let accountCreated = false;

      if (!manager) {
        temporaryPassword = managerPassword ?? generateTemporaryPassword();
        manager = await tx.user.create({
          data: {
            email,
            name: managerName?.trim() ?? wedding.name,
            passwordHash: await hashPassword(temporaryPassword),
            role: "manager",
          },
        });
        accountCreated = true;
      } else if (manager.role === "user") {
        manager = await tx.user.update({
          where: { id: manager.id },
          data: { role: "manager" },
        });
      }

      // 2) Révocation de l'ancien propriétaire (sauf s'il s'agit du même compte).
      await tx.weddingMember.deleteMany({
        where: { weddingId, role: "owner", userId: { not: manager.id } },
      });

      // 3) Le nouveau gestionnaire devient membre "owner" (upsert idempotent).
      await tx.weddingMember.upsert({
        where: { weddingId_userId: { weddingId, userId: manager.id } },
        update: { role: "owner" },
        create: { weddingId, userId: manager.id, role: "owner" },
      });

      // 4) Propriété nominative du tenant mise à jour.
      await tx.wedding.update({
        where: { id: weddingId },
        data: { ownerId: manager.id },
      });

      return { manager, temporaryPassword, accountCreated };
    });

    return NextResponse.json({
      wedding: await loadWeddingDTO(weddingId),
      manager: {
        id: result.manager.id,
        email: result.manager.email,
        name: result.manager.name,
        temporaryPassword: result.temporaryPassword,
        accountCreated: result.accountCreated,
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/* ------------------------------------------------------------------ */
/* DELETE — révoquer le gestionnaire                                    */
/* ------------------------------------------------------------------ */

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    assertCsrf(request);
    await requireSuperAdmin();

    if (!rateLimit(clientKey(request, "admin-revoke-manager"), 12, 60_000)) {
      return NextResponse.json(
        { error: "Trop de requêtes. Réessayez dans une minute." },
        { status: 429 }
      );
    }

    const { weddingId } = await params;

    await db.$transaction(async (tx) => {
      const wedding = await tx.wedding.findUnique({
        where: { id: weddingId },
        select: { id: true },
      });
      if (!wedding) throw new ApiError(404, "Mariage introuvable.");

      // Suppression de la membership "owner" : l'accès au tenant disparaît
      // immédiatement (l'isolation est régie par wedding_members).
      await tx.weddingMember.deleteMany({
        where: { weddingId, role: "owner" },
      });
    });

    return NextResponse.json({ wedding: await loadWeddingDTO(weddingId) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
