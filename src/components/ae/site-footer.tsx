import Link from "next/link";

/**
 * AE WEDDINGS — Pied de page
 * Collant au bas du viewport quand la page est courte (mt-auto sur le parent),
 * poussé naturellement par le contenu sinon. Respecte la safe-area iOS.
 */

const FOOTER_COLUMNS = [
  {
    title: "Produit",
    links: [
      { label: "Fonctionnalités", href: "#fonctionnalites" },
      { label: "Déroulement", href: "#processus" },
      { label: "Design System", href: "#design-system" },
      { label: "Tarifs", href: "#cta" },
    ],
  },
  {
    title: "Ressources",
    links: [
      { label: "Documentation", href: "#" },
      { label: "Guide du wedding planner", href: "#" },
      { label: "Journal des nouveautés", href: "#" },
      { label: "Support", href: "#" },
    ],
  },
  {
    title: "Légal",
    links: [
      { label: "Mentions légales", href: "#" },
      { label: "Confidentialité", href: "#" },
      { label: "CGU", href: "#" },
      { label: "Gestion des cookies", href: "#" },
    ],
  },
] as const;

export function SiteFooter() {
  return (
    <footer
      className="mt-auto border-t border-gold/10 bg-[#070708] pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-14"
      role="contentinfo"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          {/* Marque */}
          <div className="flex flex-col gap-4">
            <Link
              href="/"
              aria-label="AE Weddings — retour à l'accueil"
              className="flex w-fit items-center gap-3 rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-gold/40 bg-gold/10 font-display text-sm font-bold tracking-wider text-gold-light">
                AE
              </span>
              <span className="font-ui text-xs font-semibold uppercase tracking-[0.28em] text-cream">
                Weddings
              </span>
            </Link>
            <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
              L&apos;élégance rencontre l&apos;intelligence. Le SaaS qui
              orchestre vos mariages, de l&apos;invitation au dernier RSVP.
            </p>
          </div>

          {/* Colonnes de liens */}
          {FOOTER_COLUMNS.map((column) => (
            <nav
              key={column.title}
              aria-label={`Liens ${column.title}`}
              className="flex flex-col gap-4"
            >
              <h3 className="font-ui text-xs font-semibold uppercase tracking-[0.22em] text-gold">
                {column.title}
              </h3>
              <ul className="flex flex-col gap-2.5">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <a
                      href={link.href}
                      className="text-sm text-muted-foreground transition-colors duration-200 hover:text-gold-light"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div
          aria-hidden
          className="gold-hairline mt-12"
        />

        <div className="mt-6 flex flex-col items-center justify-between gap-4 sm:flex-row">
          <p className="text-xs text-muted-foreground">
            © {new Date().getFullYear()} AE Weddings — Tous droits réservés.
          </p>
          <p className="font-ui text-[11px] uppercase tracking-[0.22em] text-muted-foreground/70">
            Conçu avec exigence — Or &amp; Noir
          </p>
        </div>
      </div>
    </footer>
  );
}
