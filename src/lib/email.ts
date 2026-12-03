import { Resend } from "resend";

import { buildInvitationEmailHtml, buildInvitationEmailText } from "@/lib/email-template";

/**
 * AE WEDDINGS — Transporteur d'emails (Resend)
 *
 * Résilient par conception :
 *  - RESEND_API_KEY présente  → envoi RÉEL via l'API Resend (VPS / production).
 *  - RESEND_API_KEY absente   → mode SIMULATION (aucun envoi, appelant informé)
 *    afin que le Studio IA reste pleinement testable sans compte Resend.
 *
 * La clé n'est jamais exposée côté client : ce module n'est importé que par
 * du code serveur (routes API / outils IA).
 */

export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

/** Expéditeur affiché. Resend exige un domaine vérifié en production. */
function resendFrom(): string {
  return process.env.RESEND_FROM ?? "AE Weddings <onboarding@resend.dev>";
}

export type SendInvitationEmailInput = {
  to: string;
  guestName: string;
  weddingName: string;
  date: Date | null;
  location: string | null;
  /** URL ABSOLUE du portail d'invitation personnel. */
  invitationUrl: string;
  palette?: { primary?: string | null; background?: string | null; accent?: string | null };
};

export type SendInvitationEmailResult = {
  /** true = délivré (ou simulé avec succès "logique"). */
  ok: boolean;
  /** "resend" (envoi réel) | "simulated" (clé absente). */
  mode: "resend" | "simulated";
  /** Identifiant Resend du message (mode réel). */
  providerId?: string;
  /** Message d'erreur transportable (mode réel en échec). */
  error?: string;
};

/**
 * Envoie l'email d'invitation d'un invité. Ne lève PAS d'exception :
 * renvoie toujours un résultat typé pour que la campagne (outil IA)
 * puisse continuer sur les invités suivants et produire un rapport.
 */
export async function sendInvitationEmail(
  input: SendInvitationEmailInput
): Promise<SendInvitationEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;

  // Mode simulation : l'infrastructure d'envoi n'est pas configurée.
  if (!apiKey) {
    console.info(
      `[email:simulation] ${input.to} → ${input.invitationUrl} (RESEND_API_KEY absente, envoi simulé)`
    );
    return { ok: true, mode: "simulated" };
  }

  try {
    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send({
      from: resendFrom(),
      to: input.to,
      subject: `Votre invitation — ${input.weddingName}`,
      html: buildInvitationEmailHtml(input),
      text: buildInvitationEmailText(input),
    });

    if (error) {
      return { ok: false, mode: "resend", error: error.message ?? "Erreur Resend." };
    }
    return { ok: true, mode: "resend", providerId: data?.id ?? undefined };
  } catch (cause) {
    return {
      ok: false,
      mode: "resend",
      error: cause instanceof Error ? cause.message : "Erreur réseau Resend.",
    };
  }
}

/**
 * Base publique des liens d'invitation : NEXT_PUBLIC_APP_URL doit pointer
 * vers l'URL canonique du site sur le VPS (ex. https://mariages.exemple.fr).
 * Repli : l'origine de la requête courante (transmise par la route API).
 */
export function resolvePublicBaseUrl(requestOrigin: string | null): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  return (requestOrigin ?? "").replace(/\/+$/, "");
}
