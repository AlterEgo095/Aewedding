import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import {
  toGuestDTO,
  toMediaDTO,
  toProgramEventDTO,
  toTableDTO,
  toWeddingDTO,
} from "@/lib/api-helpers";
import { assertWeddingAccess } from "@/lib/tenancy";
import { ManagerWorkspace } from "@/components/manager/manager-workspace";
import type { ManagerSnapshot } from "@/lib/types";

/**
 * AE WEDDINGS — Espace Gestionnaire d'un mariage (Phase 3)
 *
 * Server Component : vérifie l'appartenance (équivalent RLS — le super_admin
 * passe toujours via le bypass de assertWeddingAccess), charge l'état complet
 * du tenant (mariage, invités, média, programme) et l'amorce du client.
 * Toute mutation passe par les routes API /api/weddings/[weddingId]/**, qui
 * réappliquent les gardes (assertWeddingRead / assertWeddingWrite).
 */

export const metadata: Metadata = {
  title: "Espace gestionnaire — AE Weddings",
  robots: { index: false },
};

export default async function WeddingManagerPage({
  params,
}: {
  params: Promise<{ weddingId: string }>;
}) {
  const { weddingId } = await params;
  const user = await getSessionUser();
  if (!user) {
    redirect("/");
  }

  // Garde multi-tenant : membre du mariage ou super_admin (modération).
  let membership;
  try {
    membership = await assertWeddingAccess(user.id, weddingId);
  } catch {
    notFound();
  }

  const [wedding, guests, media, program, tables] = await Promise.all([
    db.wedding.findUnique({
      where: { id: weddingId },
      include: { coverMedia: true },
    }),
    db.guest.findMany({ where: { weddingId }, orderBy: { createdAt: "asc" } }),
    db.media.findMany({
      where: { weddingId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
    db.programEvent.findMany({
      where: { weddingId },
      orderBy: [{ time: "asc" }, { sortOrder: "asc" }],
    }),
    // Plan de table (Phase 7) — tri par numéro affiché.
    db.weddingTable.findMany({
      where: { weddingId },
      orderBy: [{ number: "asc" }],
    }),
  ]);

  if (!wedding) {
    notFound();
  }

  // Matérialisation pour TS : le catch ci-dessus termine par notFound().
  const resolvedMembership = membership!;
  const canWrite =
    resolvedMembership.role === "owner" ||
    resolvedMembership.role === "planner" ||
    resolvedMembership.role === "super_admin";

  const initial: ManagerSnapshot = {
    wedding: toWeddingDTO(wedding),
    guests: guests.map(toGuestDTO),
    media: media.map((m) => toMediaDTO(m, m.id === wedding.coverMediaId)),
    program: program.map(toProgramEventDTO),
    tables: tables.map(toTableDTO),
  };

  return (
    <ManagerWorkspace
      initial={initial}
      canWrite={canWrite}
      viewerLabel={user.name ?? user.email}
    />
  );
}
