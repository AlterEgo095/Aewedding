import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { GalleryMasonry } from "@/components/public/gallery-masonry";
import { HeroSection } from "@/components/public/hero-section";
import { InvitationLookup } from "@/components/public/invitation-lookup";
import { MapSection } from "@/components/public/map-section";
import { ProgramTimeline } from "@/components/public/program-timeline";
import { WhatsappFab } from "@/components/public/whatsapp-fab";
import {
  buildWhatsAppHref,
  loadPublicWedding,
  resolveMapEmbed,
} from "@/lib/public-view";

/**
 * AE WEDDINGS — Phase 4 : SITE PUBLIC /m/[slug]
 *
 * Page vitrine d'un mariage : Hero photo + compte à rebours, WhatsApp
 * flottant, timeline du programme, carte du lieu, galerie Masonry.
 *
 * Sécurité (équivalent RLS) : le chargement passe par
 * getPublishedWeddingBySlug -> un mariage brouillon ou suspendu renvoie
 * null -> notFound() : il « n'existe pas » pour l'extérieur (404, aucune
 * fuite d'existence). Aucune donnée sensible n'est rendue (ownerId, status,
 * suspendedAt, tokens, invités... sont filtrés dans PublicWeddingView).
 *
 * Performance (LCP < 1s visé) :
 *  · rendu serveur intégral : HTML streaming, ~0 JS avant hydratation des
 *    seuls composants interactifs (countdown, visionneuse) ;
 *  · couverture Hero en next/image priority + sizes="100vw" (préchargée) ;
 *  · polices self-hostées next/font, thème en CSS pur ;
 *  · rendu dynamique (force-dynamic) : une suspension / dépublication
 *    Super Admin est effective IMMÉDIATEMENT (exigence de modération).
 */

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const view = await loadPublicWedding(slug);

  if (!view) {
    return {
      title: "Site introuvable — AE Weddings",
      robots: { index: false, follow: false },
    };
  }

  // URL absolue pour les métadonnées Open Graph (compatible préview/prod).
  const headerList = await headers();
  const host =
    headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "localhost:3000";
  const proto =
    headerList.get("x-forwarded-proto") ??
    (host.startsWith("localhost") ? "http" : "https");
  const origin = `${proto}://${host}`;

  const description =
    view.theme.description ??
    `Venez célébrer le mariage de ${view.name}${
      view.dateText ? ` le ${view.dateText}` : ""
    }${view.location ? ` à ${view.location}` : ""}.`;

  const ogImage = view.cover
    ? [
        {
          url: `${origin}${view.cover.url}`,
          width: view.cover.width ?? 1920,
          height: view.cover.height ?? 1080,
          alt: view.cover.alt,
        },
      ]
    : undefined;

  return {
    title: `${view.name} — Notre mariage`,
    description,
    alternates: { canonical: `/m/${view.slug}` },
    openGraph: {
      title: `${view.name} — Notre mariage`,
      description,
      url: `/m/${view.slug}`,
      siteName: "AE Weddings",
      type: "website",
      locale: "fr_FR",
      images: ogImage,
    },
    twitter: {
      card: ogImage ? "summary_large_image" : "summary",
      title: `${view.name} — Notre mariage`,
      description,
    },
  };
}

export default async function PublicWeddingPage({ params }: PageProps) {
  const { slug } = await params;
  const view = await loadPublicWedding(slug);

  if (!view) notFound();

  const whatsappHref = buildWhatsAppHref(view.whatsappContact, view.name);
  const map = resolveMapEmbed(view.mapUrl, view.venueName, view.location);

  const hasProgram = view.program.length > 0;
  const hasGallery = view.gallery.length > 0;
  const hasGuests = view.hasGuests;

  // Variables de thème du mariage (couleurs validées hex à l'écriture).
  const themeVars = {
    "--w-primary": view.theme.primary,
    "--w-accent": view.theme.accent,
  } as React.CSSProperties;

  // Données structurées Event (SEO)
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Event",
    name: `Mariage de ${view.name}`,
    description: view.theme.description ?? undefined,
    startDate: view.dateIso ?? undefined,
    location:
      view.location || view.venueName
        ? {
            "@type": "Place",
            name: view.venueName ?? undefined,
            address: view.location ?? undefined,
          }
        : undefined,
    image: view.cover ? [view.cover.url] : undefined,
    eventStatus: "https://schema.org/EventScheduled",
  };

  return (
    <div style={themeVars} className="flex min-h-screen flex-col bg-ink">
      <script
        type="application/ld+json"
        // Données construites exclusivement depuis la base (sérialisation
        // JSON.stringify : sûre pour l'inclusion dans une balise script).
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <HeroSection view={view} />

      <main className="flex-1">
        {/*
          Phase 5 — Recherche d'invitation (findGuestByName) :
          un invité qui ne retrouve pas son lien le récupère ici.
          Affiché seulement si le mariage a au moins un invité enregistré.
        */}
        {hasGuests ? (
          <InvitationLookup slug={view.slug} weddingName={view.name} />
        ) : null}

        {hasProgram ? <ProgramTimeline program={view.program} /> : null}

        <MapSection map={map} venueName={view.venueName} location={view.location} />

        {hasGallery ? (
          <section
            id="galerie"
            className="relative mx-auto w-full max-w-6xl px-6 pb-24 sm:pb-32"
          >
            <header className="mb-12 text-center">
              <p className="font-ui text-[11px] uppercase tracking-[0.4em] text-muted-foreground">
                Nos souvenirs
              </p>
              <h2 className="text-gradient-gold font-display mt-4 text-3xl font-bold sm:text-5xl">
                Galerie
              </h2>
              <div aria-hidden="true" className="gold-hairline mx-auto mt-6 w-52" />
            </header>
            <GalleryMasonry items={view.gallery} />
          </section>
        ) : null}
      </main>

      <footer className="mt-auto border-t border-border/40 bg-surface/60">
        <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-4 px-6 py-10 text-center">
          {view.theme.description ? (
            <p className="max-w-xl text-balance font-display text-sm italic text-muted-foreground">
              « {view.theme.description} »
            </p>
          ) : null}
          <div aria-hidden="true" className="gold-hairline w-40" />
          <p className="font-ui text-[11px] uppercase tracking-[0.3em] text-muted-foreground">
            Propulsé par{" "}
            <Link
              href="/"
              className="font-semibold text-gold transition-colors hover:text-gold-light"
            >
              AE Weddings
            </Link>
          </p>
        </div>
      </footer>

      {whatsappHref ? <WhatsappFab href={whatsappHref} /> : null}
    </div>
  );
}
