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
import { assertWeddingAccess } from "@/lib/tenancy";
import { WorkspaceClient } from "@/components/dashboard/workspace-client";

/**
 * AE WEDDINGS — Studio IA d'un mariage
 *
 * Espace créatif hérité de la première génération de la plateforme : l'agent
 * IA (thème, invitation, invités) reste disponible en complément de l'Espace
 * Gestionnaire (/dashboard/[weddingId]) qui pilote les paramètres, la galerie,
 * le programme et la publication du site public.
 *
 * Server Component : vérifie l'appartenance (équivalent RLS), charge l'état
 * initial complet et l'amorce du client. Toute mutation ultérieure passe par
 * les routes API, qui réappliquent le garde multi-tenant.
 */

export const metadata: Metadata = {
  title: "Studio IA — AE Weddings",
  robots: { index: false },
};

export default async function WeddingStudioPage({
  params,
}: {
  params: Promise<{ weddingId: string }>;
}) {
  const { weddingId } = await params;
  const user = await getSessionUser();
  if (!user) {
    redirect("/");
  }

  // Garde multi-tenant (bypass super_admin inclus).
  try {
    await assertWeddingAccess(user.id, weddingId);
  } catch {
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
