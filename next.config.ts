import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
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
