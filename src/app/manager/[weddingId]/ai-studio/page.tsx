import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { loadWeddingSnapshot, toAiMessageDTO } from "@/lib/api-helpers";
import { assertWeddingAccess } from "@/lib/tenancy";
import { AiStudio } from "@/components/manager/ai-studio/ai-studio";

/**
 * AE WEDDINGS — Studio IA d'un mariage (Phase 6)
 *
 * URL canonique : /manager/[weddingId]/ai-studio
 * Vue scindée : conversation streamée avec l'agent (gauche) + aperçu live
 * du site public / de l'invitation (droite), rafraîchi à chaque mutation
 * de l'IA.
 *
 * Server Component : vérifie l'authentification ET l'appartenance au tenant
 * (équivalent RLS — un gestionnaire ne peut ouvrir que SES mariages), puis
 * charge l'état initial. Toute mutation ultérieure passe par POST /api/chat
 * qui réapplique le garde multi-tenant côté serveur.
 */

export const metadata: Metadata = {
  title: "Studio IA — AE Weddings",
  robots: { index: false },
};

export default async function AiStudioPage({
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

  const [snapshot, history] = await Promise.all([
    loadWeddingSnapshot(weddingId),
    db.aiMessage.findMany({
      where: { weddingId },
      orderBy: { createdAt: "asc" },
      take: 200,
    }),
  ]);

  if (!snapshot) {
    notFound();
  }

  return <AiStudio initialSnapshot={snapshot} initialMessages={history.map(toAiMessageDTO)} />;
}
