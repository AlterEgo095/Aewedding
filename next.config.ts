import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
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
   * les layouts (sidebar = liste des mariages) doivent être re-rendus
   * à chaque navigation client. Sans cela, le Router Cache sert un
   * payload périmé après la création d'un mariage (compteur à 0).
   */
  experimental: {
    staleTimes: {
      dynamic: 0,
      static: 0,
    },
  },
};

export default nextConfig;
