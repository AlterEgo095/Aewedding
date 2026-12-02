import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import {
  toAiMessageDTO,
  toGuestDTO,
  toInvitationDTO,
  toWeddingDTO,
} from "@/lib/api-helpers";
import { WorkspaceClient } from "@/components/dashboard/workspace-client";

/**
 * AE WEDDINGS — Espace de travail d'un mariage (tenant)
 *
 * Server Component : vérifie l'appartenance (équivalent RLS), charge
 * l'état initial complet (mariage, invités, invitations, historique IA)
 * et l'amorce du client. Toute mutation ultérieure passe par les routes
 * API, qui réappliquent le garde multi-tenant.
 */

export const metadata: Metadata = {
  title: "Espace de travail — AE Weddings",
  robots: { index: false },
};

export default async function WeddingWorkspacePage({
  params,
}: {
  params: Promise<{ weddingId: string }>;
}) {
  const { weddingId } = await params;
  const user = await getSessionUser();
  if (!user) {
    redirect("/");
  }

  // Garde multi-tenant : l'utilisateur doit être membre du mariage.
  const membership = await db.weddingMember.findUnique({
    where: { weddingId_userId: { weddingId, userId: user.id } },
  });
  if (!membership) {
    notFound();
  }

  const [wedding, guests, invitations, messages] = await Promise.all([
    db.wedding.findUnique({
      where: { id: weddingId },
    }),
    db.guest.findMany({
      where: { weddingId },
      orderBy: { createdAt: "asc" },
    }),
    db.invitation.findMany({
      where: { weddingId },
      orderBy: { createdAt: "desc" },
    }),
    db.aiMessage.findMany({
      where: { weddingId },
      orderBy: { createdAt: "asc" },
      take: 200,
    }),
  ]);

  if (!wedding) {
    notFound();
  }

  return (
    <WorkspaceClient
      initial={{
        wedding: toWeddingDTO(wedding),
        guests: guests.map(toGuestDTO),
        invitations: invitations.map(toInvitationDTO),
      }}
      initialMessages={messages.map(toAiMessageDTO)}
    />
  );
}
