import { InvitationNotFound } from "@/components/invitation/invitation-not-found";

/**
 * AE WEDDINGS — Phase 5 : boundary not-found du portail d'invitation.
 *
 * Déclenchée par notFound() dans la page quand le couple (slug, token) est
 * invalide : réponse HTTP 404 ET interface dédiée « Invitation
 * introuvable » (le message spécifique est conservé, contrairement à la
 * boundary 404 générique du site /m/[slug]).
 */
export default function InvitationTokenNotFound() {
  return <InvitationNotFound />;
}
