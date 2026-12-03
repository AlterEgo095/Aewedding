import Link from "next/link";

/**
 * AE WEDDINGS — 404 du site public /m/[slug].
 *
 * Un slug inconnu, un brouillon ou un mariage suspendu répondent 404 sans
 * divulguer lequel des trois cas s'applique (aucune fuite d'existence).
 */
export default function PublicWeddingNotFound() {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-6 text-center grain">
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
      <p className="text-gradient-gold font-display mt-8 text-7xl font-bold sm:text-8xl">
        404
      </p>
      <div aria-hidden="true" className="gold-hairline mt-6 w-44" />
      <h1 className="font-display mt-8 text-2xl font-semibold text-cream sm:text-3xl">
        Site introuvable
      </h1>
      <p className="mt-4 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
        Ce site de mariage n&apos;existe pas, ou il n&apos;est pas encore
        publié. Vérifiez le lien reçu des mariés.
      </p>
      <Link
        href="/"
        className="mt-10 inline-flex items-center rounded-full border border-gold/40 px-6 py-3 font-ui text-xs font-semibold uppercase tracking-[0.2em] text-gold transition-colors hover:bg-accent"
      >
        Découvrir AE Weddings
      </Link>
    </main>
  );
}
