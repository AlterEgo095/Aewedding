import Link from "next/link";

import { AeButton } from "@/components/ae/ae-button";

/**
 * AE WEDDINGS — Phase 5 : écran « invitation introuvable ».
 *
 * Un slug inconnu, un token invalide, un lien révoqué, un mariage
 * dépublié ou suspendu produisent EXACTEMENT le même écran : aucune
 * information sur l'existence du mariage ou du token ne fuit.
 */
export function InvitationNotFound() {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 text-center grain">
      <div
        aria-hidden="true"
        className="gold-ring animate-float absolute -left-20 top-24 h-72 w-72 rounded-full opacity-50"
      />
      <div
        aria-hidden="true"
        className="gold-ring animate-float-delayed absolute -right-16 bottom-16 h-80 w-80 rounded-full opacity-40"
      />

      <p className="font-ui text-[11px] uppercase tracking-[0.4em] text-muted-foreground">
        AE Weddings
      </p>
      <div aria-hidden="true" className="gold-hairline mt-8 w-40" />
      <h1 className="font-display mt-8 text-3xl font-bold text-cream sm:text-4xl">
        Invitation introuvable
      </h1>
      <p className="mt-4 max-w-md text-sm leading-relaxed text-muted-foreground">
        Ce lien personnel est invalide, a été révoqué, ou le site du mariage
        n&apos;est plus accessible. Vérifiez le lien reçu des mariés, ou
        contactez-les directement.
      </p>
      <AeButton variant="outline" asChild className="mt-10">
        <Link href="/">Retour à l&apos;accueil</Link>
      </AeButton>
    </main>
  );
}
