import type { Metadata, Viewport } from "next";
import { Cinzel, Inter, Montserrat } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { CsrfProvider } from "@/components/ae/csrf-provider";

/* ==========================================================================
   AE WEDDINGS — Typographie (next/font, auto-hébergée, sans CLS)
   - Cinzel      : titres nobles (display)
   - Inter       : texte courant (body)
   - Montserrat  : boutons / labels (ui)
   ========================================================================== */

const cinzel = Cinzel({
  variable: "--font-cinzel",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800", "900"],
  display: "swap",
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const montserrat = Montserrat({
  variable: "--font-montserrat",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "AE Weddings — L'intelligence artificielle au service de votre mariage",
  description:
    "SaaS multi-tenant pour planners et couples : agent IA de création d'invitations, gestion des invités, RSVP en temps réel et envoi d'emails élégants.",
  keywords: [
    "mariage",
    "invitation",
    "IA",
    "RSVP",
    "wedding planner",
    "SaaS",
    "AE Weddings",
  ],
  authors: [{ name: "AE Weddings" }],
  openGraph: {
    title: "AE Weddings — Mariages orchestrés par l'IA",
    description:
      "Créez, gérez et envoyez vos invitations de mariage avec un agent IA. Suivi des RSVP en temps réel.",
    siteName: "AE Weddings",
    type: "website",
    locale: "fr_FR",
  },
  twitter: {
    card: "summary_large_image",
    title: "AE Weddings — Mariages orchestrés par l'IA",
    description:
      "Créez, gérez et envoyez vos invitations de mariage avec un agent IA.",
  },
};

export const viewport: Viewport = {
  themeColor: "#050505",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="fr"
      className="dark"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <body
        className={`${cinzel.variable} ${inter.variable} ${montserrat.variable} antialiased bg-background text-foreground`}
      >
        <CsrfProvider />
        {children}
        <Toaster />
      </body>
    </html>
  );
}
