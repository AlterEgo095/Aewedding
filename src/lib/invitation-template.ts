import type { ThemeConfig } from "@/lib/types";

/**
 * AE WEDDINGS — Moteur de gabarit d'invitation
 *
 * Génère un document HTML autonome (styles inline, aucune dépendance JS)
 * à partir du thème du mariage. Utilisé :
 *   - par l'outil IA createInvitation (persistance Invitation.htmlContent)
 *   - par l'aperçu live du dashboard (iframe srcDoc)
 *
 * Sécurité : toutes les valeurs dynamiques sont échappées ; les polices
 * issues du thème sont nettoyées avant insertion dans l'URL Google Fonts.
 */

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** N'autorise que lettres/espaces/chiffres pour un nom de police d'URL. */
function safeFont(value: string): string {
  return value.replace(/[^a-zA-Z0-9 ]/g, "").trim().slice(0, 60);
}

/** Date longue en français (ex. "samedi 14 juin 2025"). */
function formatDate(date: Date | null): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export type InvitationTemplateInput = {
  weddingName: string;
  date: Date | null;
  location: string | null;
  theme: ThemeConfig;
  /** Message personnalisé rédigé par l'IA (facultatif). */
  customMessage?: string | null;
  /** Nom de la version d'invitation (ex. "Invitation principale"). */
  title?: string | null;
};

/**
 * Construit le HTML complet de l'invitation.
 * Les animations respectent prefers-reduced-motion (règle du Master Prompt).
 */
export function buildInvitationHtml(input: InvitationTemplateInput): string {
  const { weddingName, theme } = input;
  const { palette, typography } = theme;

  const display = safeFont(typography.display) || "Cinzel";
  const body = safeFont(typography.body) || "Inter";
  const primary = /^#[0-9a-fA-F]{3,6}$/.test(palette.primary) ? palette.primary : "#d4af37";
  const background = /^#[0-9a-fA-F]{3,6}$/.test(palette.background) ? palette.background : "#0f0f11";
  const accent = /^#[0-9a-fA-F]{3,6}$/.test(palette.accent) ? palette.accent : "#f3e5ab";

  const dateLabel = formatDate(input.date);
  const location = input.location?.trim() ? input.location.trim().slice(0, 160) : null;
  const message = input.customMessage?.trim() ? input.customMessage.trim().slice(0, 600) : null;
  const title = input.title?.trim().slice(0, 80) || "Invitation";

  const fontsHref = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(display)}:wght@400;600;700&family=${encodeURIComponent(body)}:wght@300;400;500&display=swap`;

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)} — ${esc(weddingName)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link rel="stylesheet" href="${esc(fontsHref)}" />
<style>
  :root {
    --gold: ${primary};
    --bg: ${background};
    --accent: ${accent};
    --font-display: "${display}", Georgia, serif;
    --font-body: "${body}", system-ui, sans-serif;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { min-height: 100%; }
  body {
    font-family: var(--font-body);
    color: #f5f5f5;
    background:
      radial-gradient(900px 480px at 50% -10%, color-mix(in srgb, var(--gold) 16%, transparent), transparent 70%),
      radial-gradient(700px 420px at 85% 110%, color-mix(in srgb, var(--gold) 10%, transparent), transparent 70%),
      var(--bg);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 32px 16px;
  }
  .card {
    width: min(100%, 620px);
    border: 1px solid color-mix(in srgb, var(--gold) 32%, transparent);
    border-radius: 24px;
    background: linear-gradient(180deg, color-mix(in srgb, var(--gold) 5%, transparent), transparent 40%),
      rgba(0, 0, 0, 0.35);
    box-shadow: 0 40px 120px rgba(0, 0, 0, 0.55), 0 0 60px color-mix(in srgb, var(--gold) 12%, transparent);
    padding: 56px 40px;
    text-align: center;
    position: relative;
    overflow: hidden;
  }
  .hairline {
    height: 1px;
    background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--gold) 55%, transparent), transparent);
    margin: 26px auto;
    width: 72%;
  }
  .diamond {
    width: 10px; height: 10px;
    background: linear-gradient(135deg, var(--accent), var(--gold));
    transform: rotate(45deg);
    margin: 0 auto 22px;
    box-shadow: 0 0 18px color-mix(in srgb, var(--gold) 60%, transparent);
  }
  .eyebrow {
    font-family: var(--font-ui, var(--font-body));
    font-size: 11px;
    letter-spacing: 0.34em;
    text-transform: uppercase;
    color: color-mix(in srgb, var(--accent) 80%, white 0%);
    margin-bottom: 18px;
  }
  h1 {
    font-family: var(--font-display);
    font-weight: 700;
    font-size: clamp(2rem, 6vw, 3.2rem);
    line-height: 1.15;
    color: var(--accent);
    text-wrap: balance;
  }
  .vibe {
    margin-top: 10px;
    font-size: 13px;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: color-mix(in srgb, var(--gold) 85%, white 10%);
  }
  .date {
    font-family: var(--font-display);
    font-size: 17px;
    color: #f5f5f5;
  }
  .location { font-size: 15px; color: #c9c9cf; line-height: 1.7; }
  .message {
    font-size: 15px;
    line-height: 1.9;
    color: #d6d6dc;
    max-width: 46ch;
    margin: 0 auto;
    font-style: italic;
  }
  .rsvp {
    display: inline-block;
    margin-top: 8px;
    padding: 14px 34px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--gold) 60%, transparent);
    background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 90%, transparent), var(--gold));
    color: #101010;
    font-weight: 600;
    font-size: 12px;
    letter-spacing: 0.22em;
    text-transform: uppercase;
    box-shadow: 0 10px 40px color-mix(in srgb, var(--gold) 35%, transparent);
  }
  .rsvp-note { margin-top: 14px; font-size: 12px; color: #8f8f97; }
  .footer {
    margin-top: 34px;
    font-size: 10px;
    letter-spacing: 0.3em;
    text-transform: uppercase;
    color: color-mix(in srgb, var(--gold) 60%, transparent);
  }
  @keyframes fadeUp {
    from { opacity: 0; transform: translateY(14px); }
    to { opacity: 1; transform: none; }
  }
  .card > * { animation: fadeUp 0.7s ease both; }
  .card > *:nth-child(2) { animation-delay: 0.08s; }
  .card > *:nth-child(3) { animation-delay: 0.16s; }
  .card > *:nth-child(4) { animation-delay: 0.24s; }
  @media (prefers-reduced-motion: reduce) {
    .card > * { animation: none !important; }
  }
  @media (max-width: 480px) {
    .card { padding: 44px 24px; border-radius: 18px; }
  }
</style>
</head>
<body>
  <main class="card">
    <div class="diamond" aria-hidden="true"></div>
    ${dateLabel ? `<p class="eyebrow">${esc(dateLabel)}</p>` : ""}
    <h1>${esc(weddingName)}</h1>
    <p class="vibe">${esc(theme.vibe)}</p>
    <div class="hairline" aria-hidden="true"></div>
    ${location ? `<p class="location">${esc(location)}</p>` : ""}
    ${dateLabel && location ? '<div class="hairline" aria-hidden="true"></div>' : ""}
    ${message ? `<p class="message">« ${esc(message)} »</p>` : '<p class="message">Nous vous invitons à célébrer notre union, entourés de ceux qui nous sont chers.</p>'}
    <div class="hairline" aria-hidden="true"></div>
    <span class="rsvp">Confirmer ma présence</span>
    <p class="rsvp-note">Répondez via le lien personnel figurant dans votre invitation.</p>
    <p class="footer">AE Weddings · ${esc(theme.vibe)}</p>
  </main>
</body>
</html>`;
}
