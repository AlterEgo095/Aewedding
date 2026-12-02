import type { Metadata } from "next";
import Link from "next/link";

import { db } from "@/lib/db";
import { DEFAULT_THEME, parseThemeConfig } from "@/lib/theme";
import { buildInvitationHtml } from "@/lib/invitation-template";
import type { PortalGuestDTO, PortalWeddingDTO } from "@/lib/types";
import { AeButton } from "@/components/ae/ae-button";
import {
  InvitationExperience,
} from "@/components/invitation/invitation-experience";

/**
 * AE WEDDINGS — Portail invité public (Phase 4)
 *
 * Route : /invitation/[slug]/[token]
 *
 * Le couple (slug du mariage + token UUID personnel de l'invité) est la
 * seule clé d'accès — aucun compte requis. Le gabarit d'invitation est
 * rendu en Server Component : si aucune invitation IA n'existe encore,
 * une version par défaut est générée à la volée à partir du thème du
 * mariage. Toute correspondance infructueuse renvoie une page d'erreur
 * élégante, sans fuite d'information.
 */

export const metadata: Metadata = {
  title: "Votre invitation — AE Weddings",
  robots: { index: false },
};

type GuestInvitationPageProps = {
  params: Promise<{ slug: string; token: string }>;
};

/** Vue élégante pour un lien invalide (aucune info sur l'existence). */
function PortalNotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 px-4 text-center">
      <p className="font-ui text-[11px] font-semibold uppercase tracking-[0.3em] text-gold/80">
        AE Weddings
      </p>
      <h1 className="font-display text-3xl font-bold text-cream sm:text-4xl">
        Invitation introuvable
      </h1>
      <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
        Ce lien personnel est invalide ou a été révoqué. Vérifiez le lien reçu
        dans votre invitation, ou contactez les organisateurs.
      </p>
      <AeButton variant="outline" asChild>
        <Link href="/">Retour à l&apos;accueil</Link>
      </AeButton>
    </main>
  );
}

export default async function GuestInvitationPage({
  params,
}: GuestInvitationPageProps) {
  const { slug, token } = await params;

  // Garde : token UUID strict (l'URL est publique, on filtre tôt).
  const UUID_RE =
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
  if (!UUID_RE.test(token)) {
    return <PortalNotFound />;
  }

  const wedding = await db.wedding.findUnique({ where: { slug } });
  const guest = await db.guest.findUnique({ where: { guestToken: token } });
  if (!wedding || !guest || guest.weddingId !== wedding.id) {
    return <PortalNotFound />;
  }

  // Invitation IA principale, sinon gabarit par défaut construit à la volée.
  const invitation = await db.invitation.findFirst({
    where: { weddingId: wedding.id },
    orderBy: [{ isPrimary: "desc" }, { updatedAt: "desc" }],
  });

  const invitationHtml =
    invitation?.htmlContent ??
    buildInvitationHtml({
      weddingName: wedding.name,
      date: wedding.date,
      location: wedding.location,
      theme: parseThemeConfig(wedding.themeConfig) ?? DEFAULT_THEME,
      customMessage: null,
      title: null,
    });

  const portalWedding: PortalWeddingDTO = {
    id: wedding.id,
    name: wedding.name,
    slug: wedding.slug,
    date: wedding.date ? wedding.date.toISOString() : null,
    location: wedding.location,
  };

  const portalGuest: PortalGuestDTO = {
    id: guest.id,
    name: guest.name,
    rsvpStatus: ["pending", "confirmed", "declined", "maybe"].includes(
      guest.rsvpStatus
    )
      ? (guest.rsvpStatus as PortalGuestDTO["rsvpStatus"])
      : "pending",
    dietaryReqs: guest.dietaryReqs,
  };

  return (
    <InvitationExperience
      weddingId={wedding.id}
      wedding={portalWedding}
      token={token}
      guest={portalGuest}
      initialInvitationHtml={invitationHtml}
    />
  );
}
