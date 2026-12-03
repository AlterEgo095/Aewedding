import type { ThemeConfig } from "@/lib/types";

/**
 * AE WEDDINGS — Configuration de thème
 *
 * Le thème est stocké en JSON dans Wedding.themeConfig. La configuration
 * par défaut incarne l'identité "Or & Noir" de la marque ; l'IA peut la
 * muter partiellement via l'outil updateWeddingTheme (fusion stricte).
 */

export const DEFAULT_THEME: ThemeConfig = {
  vibe: "Or & Noir — élégance royale",
  palette: {
    primary: "#d4af37",
    background: "#0f0f11",
    accent: "#f3e5ab",
  },
  typography: {
    display: "Cinzel",
    body: "Inter",
  },
};

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** Valide une couleur hexadécimale (ou renvoie null). */
export function safeHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return HEX_RE.test(trimmed) ? trimmed : null;
}

/** Limite une chaîne arbitraire (longueur + trim). */
export function safeText(value: unknown, maxLength = 120): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

/**
 * Fusionne un patch partiel dans un thème existant.
 * Seuls les champs valides sont appliqués ; le reste est conservé.
 */
export function mergeThemeConfig(
  current: ThemeConfig | null,
  patch: {
    vibe?: string | null;
    primaryColor?: string | null;
    backgroundColor?: string | null;
    accentColor?: string | null;
    fontDisplay?: string | null;
    fontBody?: string | null;
    description?: string | null;
  }
): ThemeConfig {
  const base: ThemeConfig = current
    ? {
        vibe: current.vibe ?? DEFAULT_THEME.vibe,
        palette: { ...DEFAULT_THEME.palette, ...current.palette },
        typography: { ...DEFAULT_THEME.typography, ...current.typography },
        description: current.description,
      }
    : { ...DEFAULT_THEME, palette: { ...DEFAULT_THEME.palette }, typography: { ...DEFAULT_THEME.typography } };

  const next: ThemeConfig = { ...base, palette: { ...base.palette }, typography: { ...base.typography } };

  const vibe = safeText(patch.vibe, 80);
  if (vibe) next.vibe = vibe;

  const primary = safeHex(patch.primaryColor);
  if (primary) next.palette.primary = primary;
  const background = safeHex(patch.backgroundColor);
  if (background) next.palette.background = background;
  const accent = safeHex(patch.accentColor);
  if (accent) next.palette.accent = accent;

  const fontDisplay = safeText(patch.fontDisplay, 60);
  if (fontDisplay) next.typography.display = fontDisplay;
  const fontBody = safeText(patch.fontBody, 60);
  if (fontBody) next.typography.body = fontBody;

  const description = safeText(patch.description, 400);
  if (description) next.description = description;

  return next;
}

/** Parse le JSON stocké en base, avec repli sur le thème par défaut. */
export function parseThemeConfig(raw: string | null): ThemeConfig | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ThemeConfig>;
    if (!parsed || typeof parsed !== "object") return null;
    return mergeThemeConfig(DEFAULT_THEME, {
      vibe: parsed.vibe ?? null,
      primaryColor: parsed.palette?.primary ?? null,
      backgroundColor: parsed.palette?.background ?? null,
      accentColor: parsed.palette?.accent ?? null,
      fontDisplay: parsed.typography?.display ?? null,
      fontBody: parsed.typography?.body ?? null,
      description: parsed.description ?? null,
    });
  } catch {
    return null;
  }
}
