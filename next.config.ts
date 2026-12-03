import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /**
   * AE WEDDINGS — Phase 5 : l'ancien portail invité /invitation/[slug]/[token]
   * est migré sous le site public /m/[slug]/invitation/[token] (gardes
   * publié + non suspendu applicables). Redirection 301 : les liens déjà
   * partagés par email/SMS continuent de fonctionner sans casser le SEO.
   */
  async redirects() {
    return [
      {
        source: "/invitation/:slug/:token",
        destination: "/m/:slug/invitation/:token",
        permanent: true,
      },
    ];
  },
  // Les erreurs de typage doivent faire échouer le build — jamais ignorées.
  typescript: {
    ignoreBuildErrors: false,
  },
  /**
   * AE WEDDINGS — Phase 4 (site public /m/[slug]) :
   * niveaux de qualité autorisés pour l'optimiseur next/image. Le Hero du
   * site public utilise quality 85 ; la galerie reste au défaut (75).
   * Formats : WebP et AVIF automatiques selon le navigateur.
   */
  images: {
    qualities: [70, 75, 85],
    formats: ["image/avif", "image/webp"],
  },
  // Strict mode : révèle les effets non idempotents en développement.
  reactStrictMode: true,
  /**
   * AE WEDDINGS — fraîcheur des données du dashboard :
   * les layouts (sidebar = liste des mariages) doivent être re-rendus à
   * chaque navigation client. Sans cela, le Router Cache sert un payload
   * périmé après la création d'un mariage (compteur à 0).
   * NB (next 16.5+) : staleTimes.static a un minimum de 30 s — la fraîcheur
   * des pages DYNAMIQUES (dynamic: 0) reste le levier principal.
   */
  experimental: {
    staleTimes: {
      dynamic: 0,
      static: 30,
    },
  },
};

export default nextConfig;
