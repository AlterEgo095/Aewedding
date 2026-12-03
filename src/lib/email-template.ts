/**
 * AE WEDDINGS — Gabarit HTML d'email d'invitation (Resend)
 *
 * Email "email-client safe" : mise en page en <table>, styles 100% inline,
 * aucune police externe (fallback Georgia/system-ui), bouton CTA en table
 * arrondie. Thème Or & Noir de la marque, personnalisé avec la palette du
 * mariage lorsqu'un thème est actif.
 *
 * Le lien d'invitation est ABSOLU : {origin}/m/{slug}/invitation/{guestToken}
 * — le token est la clé d'accès personnelle générée en Phase 5.
 */

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Date longue en français (ex. "samedi 14 juin 2025"). */
export function formatEmailDate(date: Date | null): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export type InvitationEmailInput = {
  /** Prénom / nom de l'invité (personnalisation du salutation). */
  guestName: string;
  weddingName: string;
  /** Date du mariage (affichée si présente). */
  date: Date | null;
  location: string | null;
  /** URL ABSOLUE de l'invitation personnelle /m/{slug}/invitation/{token}. */
  invitationUrl: string;
  /** Palette du thème actif (fallback Or & Noir de la marque). */
  palette?: { primary?: string | null; background?: string | null; accent?: string | null };
};

/**
 * Construit le HTML complet de l'email. Largeur 600px max, fond sombre,
 * carte noire bordée d'or, CTA "Voir mon invitation".
 */
export function buildInvitationEmailHtml(input: InvitationEmailInput): string {
  const primary = /^#[0-9a-fA-F]{3,6}$/.test(input.palette?.primary ?? "")
    ? (input.palette?.primary as string)
    : "#d4af37";
  const background = /^#[0-9a-fA-F]{3,6}$/.test(input.palette?.background ?? "")
    ? (input.palette?.background as string)
    : "#0f0f11";
  const accent = /^#[0-9a-fA-F]{3,6}$/.test(input.palette?.accent ?? "")
    ? (input.palette?.accent as string)
    : "#f3e5ab";

  const dateLabel = formatEmailDate(input.date);
  const location = input.location?.trim().slice(0, 160) || null;
  const firstName = input.guestName.trim().split(/\s+/)[0] || input.guestName.trim();

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Votre invitation — ${esc(input.weddingName)}</title>
</head>
<body style="margin:0;padding:0;background-color:#080809;font-family:Georgia,'Times New Roman',serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#080809;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
          <!-- En-tête marque -->
          <tr>
            <td align="center" style="padding:8px 0 20px;">
              <span style="font-size:11px;letter-spacing:0.4em;text-transform:uppercase;color:#8a7a3f;">AE&nbsp;WEDDINGS</span>
            </td>
          </tr>
          <!-- Carte principale -->
          <tr>
            <td bgcolor="${esc(background)}" style="background-color:${esc(background)};border:1px solid ${esc(primary)}55;border-radius:20px;padding:48px 36px 44px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,0.5);">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <!-- Losange or -->
                <tr>
                  <td align="center" style="padding-bottom:22px;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr><td width="10" height="10" style="background-color:${esc(primary)};font-size:0;line-height:0;">&nbsp;</td></tr>
                    </table>
                  </td>
                </tr>
                ${dateLabel ? `<tr><td align="center" style="padding-bottom:14px;font-family:Georgia,serif;font-size:11px;letter-spacing:0.32em;text-transform:uppercase;color:${esc(accent)}cc;">${esc(dateLabel)}</td></tr>` : ""}
                <tr>
                  <td align="center" style="font-family:Georgia,serif;font-size:30px;line-height:1.2;font-weight:bold;color:${esc(accent)};padding-bottom:12px;">
                    ${esc(input.weddingName)}
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding:14px 0 22px;">
                    <table role="presentation" width="60%" cellpadding="0" cellspacing="0" border="0" style="width:60%;"><tr><td height="1" style="background-color:${esc(primary)}66;font-size:0;line-height:0;">&nbsp;</td></tr></table>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="font-family:Georgia,serif;font-size:15px;line-height:1.9;color:#d6d6dc;padding-bottom:10px;">
                    Cher(e) ${esc(firstName)},
                  </td>
                </tr>
                <tr>
                  <td align="center" style="font-family:Georgia,serif;font-size:15px;line-height:1.9;color:#d6d6dc;padding-bottom:14px;">
                    Vous êtes officiellement convié(e) à célébrer notre union,
                    entourés de ceux qui nous sont les plus chers.
                  </td>
                </tr>
                ${location ? `<tr><td align="center" style="font-family:Georgia,serif;font-size:13px;line-height:1.7;color:#9a9aa2;padding-bottom:26px;">${esc(location)}</td></tr>` : ""}
                <tr>
                  <td align="center" style="padding:10px 0 26px;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">
                      <tr>
                        <td align="center" bgcolor="${esc(primary)}" style="border-radius:999px;">
                          <a href="${esc(input.invitationUrl)}" style="display:inline-block;padding:15px 38px;font-family:Helvetica,Arial,sans-serif;font-size:12px;font-weight:bold;letter-spacing:0.22em;text-transform:uppercase;color:#101010;text-decoration:none;border-radius:999px;background-color:${esc(primary)};">
                            Voir mon invitation
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="font-family:Helvetica,Arial,sans-serif;font-size:11px;line-height:1.6;color:#8f8f97;padding-bottom:6px;">
                    Ce lien personnel vous permet de confirmer votre présence
                    en quelques secondes, sans créer de compte.
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Pied -->
          <tr>
            <td align="center" style="padding:22px 12px 4px;font-family:Helvetica,Arial,sans-serif;font-size:10px;letter-spacing:0.28em;text-transform:uppercase;color:#8a7a3f66;">
              AE Weddings · L'art de recevoir
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/** Version texte brut (clients sans HTML / accessibilité). */
export function buildInvitationEmailText(input: InvitationEmailInput): string {
  const dateLabel = formatEmailDate(input.date);
  return [
    `Cher(e) ${input.guestName.trim().split(/\s+/)[0] || input.guestName},`,
    "",
    `Vous êtes officiellement convié(e) au mariage ${input.weddingName}.`,
    dateLabel ? `Date : ${dateLabel}.` : null,
    input.location?.trim() ? `Lieu : ${input.location.trim()}.` : null,
    "",
    `Ouvrez votre invitation personnelle et confirmez votre présence :`,
    input.invitationUrl,
    "",
    "— AE Weddings",
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}
