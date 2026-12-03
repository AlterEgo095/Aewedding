import { cache } from "react";

import { getPublishedWeddingBySlug } from "@/lib/tenancy";
import { parseThemeConfig, DEFAULT_THEME } from "@/lib/theme";
import type { Wedding, Media, ProgramEvent } from "@prisma/client";

/**
 * AE WEDDINGS — Phase 4 : modèle de vue du site PUBLIC /m/[slug]
 *
 * Principe de minimisation des données (équivalent RLS côté lecture publique) :
 * le site public ne reçoit JAMAIS ownerId, status, suspendedAt, comptes
 * d'invités, tokens ou emails. Seuls les champs nécessaires à l'affichage
 * sont exposés via PublicWeddingView.
 *
 * La fonction loadPublicWedding est mémoïsée par requête (React cache) :
 * generateMetadata et la page partagent une seule requête SQL.
 */

/* ------------------------------------------------------------------ */
/* Types de vue publique                                               */
/* ------------------------------------------------------------------ */

export type PublicMediaView = {
  id: string;
  /** URL de service /api/media/{id} (WebP pré-optimisé, cache immuable). */
  url: string;
  width: number | null;
  height: number | null;
  /** Texte alternatif lisible (nom de fichier humanisé). */
  alt: string;
};

export type PublicProgramItem = {
  id: string;
  /** "HH:mm" — déjà trié côté base de données. */
  time: string;
  title: string;
  description: string | null;
};

export type PublicThemeView = {
  primary: string;
  accent: string;
  background: string;
  vibe: string;
  description: string | null;
};

export type PublicWeddingView = {
  name: string;
  slug: string;
  /** ISO 8601 (UTC) — source du compte à rebours côté client. */
  dateIso: string | null;
  /** Date formatée côté serveur (fr-FR, déterministe, aucune hyse en client). */
  dateText: string | null;
  location: string | null;
  venueName: string | null;
  /** Lien de carte brut (résolu en iframe sécurisée par resolveMapEmbed). */
  mapUrl: string | null;
  /** Contact WhatsApp brut (transformé en lien wa.me par buildWhatsAppHref). */
  whatsappContact: string | null;
  theme: PublicThemeView;
  cover: PublicMediaView | null;
  gallery: PublicMediaView[];
  program: PublicProgramItem[];
  /**
   * Phase 5 — true si le mariage a au moins un invité : conditionne le
   * bloc de recherche d'invitation. Booléen volontaire (jamais le nombre).
   */
  hasGuests: boolean;
};

/* ------------------------------------------------------------------ */
/* Chargement public (publié + non suspendu uniquement)                */
/* ------------------------------------------------------------------ */

/**
 * Charge le mariage pour le site public. Un slug inconnu, un brouillon ou
 * un mariage suspendu renvoie null -> la page répond 404.
 */
export const loadPublicWedding = cache(
  async (slug: string): Promise<PublicWeddingView | null> => {
    const wedding = await getPublishedWeddingBySlug(slug);
    if (!wedding) return null;
    return buildPublicView(wedding);
  }
);

function toMediaView(media: Media): PublicMediaView {
  return {
    id: media.id,
    url: media.url,
    width: media.width,
    height: media.height,
    alt: humanizeFileName(media.fileName),
  };
}

/** "photo-couple-1.webp" -> "Photo couple 1" (alternative accessible). */
function humanizeFileName(fileName: string): string {
  const base = fileName.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim();
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : "Photo du mariage";
}

function buildPublicView(wedding: Wedding & {
  coverMedia: Media | null;
  media: Media[];
  program: ProgramEvent[];
  _count?: { guests: number };
}): PublicWeddingView {
  const theme = parseThemeConfig(wedding.themeConfig);

  return {
    name: wedding.name,
    slug: wedding.slug,
    dateIso: wedding.date ? wedding.date.toISOString() : null,
    dateText: wedding.date ? formatFrenchDate(wedding.date) : null,
    location: wedding.location,
    venueName: wedding.venueName,
    mapUrl: wedding.mapUrl,
    whatsappContact: wedding.whatsappContact,
    theme: {
      primary: theme?.palette.primary ?? DEFAULT_THEME.palette.primary,
      accent: theme?.palette.accent ?? DEFAULT_THEME.palette.accent,
      background: theme?.palette.background ?? DEFAULT_THEME.palette.background,
      vibe: theme?.vibe ?? DEFAULT_THEME.vibe,
      description: theme?.description ?? null,
    },
    cover: wedding.coverMedia ? toMediaView(wedding.coverMedia) : null,
    gallery: wedding.media.map(toMediaView),
    program: wedding.program.map((event) => ({
      id: event.id,
      time: event.time,
      title: event.title,
      description: event.description,
    })),
    hasGuests: (wedding._count?.guests ?? 0) > 0,
  };
}

/**
 * Format long français déterministe : "samedi 6 septembre 2025".
 * timeZone UTC : les dates sont stockées à minuit UTC par les formulaires
 * (new Date("2025-09-06")) — le rendu serveur et les métadonnées OG restent
 * donc identiques quelle que soit la machine.
 */
export function formatFrenchDate(date: Date): string {
  const formatted = new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

/* ------------------------------------------------------------------ */
/* WhatsApp — bouton flottant                                          */
/* ------------------------------------------------------------------ */

/**
 * Construit le lien wa.me à partir du contact stocké (8 à 15 chiffres,
 * validé à l'écriture par whatsappContactSchema). Renvoie null si absent.
 */
export function buildWhatsAppHref(
  contact: string | null,
  coupleName: string
): string | null {
  if (!contact) return null;
  const digits = contact.replace(/[^\d]/g, "");
  if (digits.length < 8) return null;
  const text = encodeURIComponent(
    `Bonjour ${coupleName} ! Nous vous contactons au sujet de votre mariage.`
  );
  return `https://wa.me/${digits}?text=${text}`;
}

/* ------------------------------------------------------------------ */
/* Carte Google Maps — iframe sécurisée                                */
/* ------------------------------------------------------------------ */

export type MapEmbed =
  | { kind: "embed"; src: string; directionsUrl: string }
  | { kind: "link"; directionsUrl: string }
  | { kind: "none" };

/**
 * Résout la carte à afficher, sans jamais intégrer une URL arbitraire
 * (protection clickjacking/phishing : seuls les domaines Google Maps sont
 * iframe-ables ; toute autre URL devient un simple lien externe).
 *
 *  · mapUrl est un lien /maps/embed -> iframe directe ;
 *  · sinon -> iframe construite depuis le lieu (output=embed) et le
 *    mapUrl d'origine devient le bouton "Itinéraire" ;
 *  · sans mapUrl mais avec un lieu -> iframe + itinéraire Google Maps.
 */
export function resolveMapEmbed(
  mapUrl: string | null,
  venueName: string | null,
  location: string | null
): MapEmbed {
  const query = [venueName, location].filter(Boolean).join(", ").trim();
  const searchUrl = query
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
    : null;

  if (mapUrl) {
    const url = mapUrl.trim();
    // Lien d'intégration Google Maps fourni par le gestionnaire -> iframe directe.
    if (/^https:\/\/(www\.)?google\.[a-z.]+\/maps\/embed/i.test(url)) {
      return { kind: "embed", src: url, directionsUrl: url };
    }
    // Tout autre URL (share link, site de salle, ...) -> lien externe uniquement.
    if (searchUrl) {
      return { kind: "embed", src: buildEmbedQuery(query), directionsUrl: url };
    }
    return { kind: "link", directionsUrl: url };
  }

  if (query && searchUrl) {
    return { kind: "embed", src: buildEmbedQuery(query), directionsUrl: searchUrl };
  }
  return { kind: "none" };
}

/** Iframe Google Maps générée depuis une requête texte (endpoint d'intégration officiel). */
function buildEmbedQuery(query: string): string {
  return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&output=embed&hl=fr`;
}
