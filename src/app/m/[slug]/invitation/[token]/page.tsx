import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { db } from "@/lib/db";
import { DEFAULT_THEME, parseThemeConfig } from "@/lib/theme";
import { buildInvitationHtml } from "@/lib/invitation-template";
import { getGuestBySlugAndToken } from "@/lib/tenancy";
import type { PortalGuestDTO, PortalWeddingDTO } from "@/lib/types";
import { InvitationExperience } from "@/components/invitation/invitation-experience";

/**
 * AE WEDDINGS — Phase 5 : INVITATION PERSONNELLE /m/[slug]/invitation/[token]
 *
 * Route publique sans compte : le couple (slug du mariage PUBLIÉ + token
 * UUID personnel de l'invité) est la seule clé d'accès. Le garde
 * getGuestBySlugAndToken garantit :
 *   · le mariage est publié et non suspendu (sinon 404 — un mariage
 *     suspendu par le Super Admin ferme INSTANTANÉMENT les invitations) ;
 *   · le token est résolu ENSEMBLE avec le slug (un token émis par un
 *     autre mariage est inutilisable ici — anti-énumération inter-tenants).
 *
 * Le gabarit d'invitation est rendu en Server Component : si aucune
 * invitation IA n'existe encore, une version par défaut est générée à la
 * volée à partir du thème du mariage. Toute correspondance infructueuse
 * appelle notFound() : réponse HTTP 404 (boundary dédiée du segment) et
 * écran « Invitation introuvable », sans fuite d'information.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Votre invitation — AE Weddings",
  robots: { index: false },
};

type GuestInvitationPageProps = {
  params: Promise<{ slug: string; token: string }>;
};

/** Token UUID strict (l'URL est publique, on filtre tôt). */
const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export default async function GuestInvitationPage({
  params,
}: GuestInvitationPageProps) {
  const { slug, token } = await params;

  if (!UUID_RE.test(token)) {
    notFound();
  }

  // Garde équivalent RLS : publié + non suspendu + token conjoint au slug.
  const guest = await getGuestBySlugAndToken(slug, token);
  if (!guest) {
    notFound();
  }
  const wedding = guest.wedding;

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
      wedding={portalWedding}
      token={token}
      guest={portalGuest}
      initialInvitationHtml={invitationHtml}
    />
  );
}
