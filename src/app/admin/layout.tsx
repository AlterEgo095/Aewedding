import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";

import { getSessionUser } from "@/lib/auth";
import { AdminShell } from "@/components/admin/admin-shell";

/**
 * AE WEDDINGS — Layout du Back-office Super Admin
 *
 * Double garde serveur :
 *  1. sans session valide → retour à l'accueil (modale d'authentification) ;
 *  2. avec un rôle autre que super_admin → page 403 dédiée (aucune donnée
 *     plateforme n'est chargée, ni rendue).
 */

export const metadata: Metadata = {
  title: "Back-office — AE Weddings",
  robots: { index: false },
};

/** Page 403 élégante, sans fuite d'information sur la plateforme. */
function AccessDenied() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="glass w-full max-w-md rounded-3xl border-gold/25 p-8 text-center shadow-[0_24px_80px_rgba(0,0,0,0.6)]">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-destructive/40 bg-destructive/10">
          <ShieldAlert aria-hidden className="size-6 text-destructive" />
        </span>
        <h1 className="mt-4 font-display text-2xl font-bold text-cream">
          Accès réservé
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Le back-office de la plateforme est réservé aux comptes Super
          Admin. Votre session actuelle ne dispose pas des privilèges
          requis.
        </p>
        <Link
          href="/dashboard"
          className="mt-6 inline-flex h-11 items-center rounded-full border border-gold/40 px-6 font-ui text-[13px] font-semibold uppercase tracking-[0.18em] text-gold-light transition-colors hover:border-gold/70 hover:bg-gold/10"
        >
          Retour au tableau de bord
        </Link>
      </div>
    </div>
  );
}

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect("/");
  }

  if (user.role !== "super_admin") {
    return <AccessDenied />;
  }

  return <AdminShell user={user}>{children}</AdminShell>;
}
