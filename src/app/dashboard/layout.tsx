import { redirect } from "next/navigation";
import type { Metadata } from "next";

import { getSessionUser } from "@/lib/auth";
import { toWeddingDTO } from "@/lib/api-helpers";
import { listAccessibleWeddings } from "@/lib/tenancy";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";

/**
 * AE WEDDINGS — Layout du dashboard
 *
 * Garde d'authentification serveur : sans session valide, retour à
 * l'accueil (modale d'authentification). La liste des mariages est
 * chargée ici et descendue au shell client (collapsible sidebar).
 */

export const metadata: Metadata = {
  title: "Tableau de bord — AE Weddings",
  robots: { index: false },
};

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect("/");
  }

  const weddings = await listAccessibleWeddings(user.id);

  return (
    <DashboardShell user={user} weddings={weddings.map(toWeddingDTO)}>
      {children}
    </DashboardShell>
  );
}
