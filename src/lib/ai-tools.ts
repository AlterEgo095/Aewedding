import { z } from "zod";

import { db } from "@/lib/db";
import { buildInvitationHtml } from "@/lib/invitation-template";
import { mergeThemeConfig, parseThemeConfig } from "@/lib/theme";
import type { WeddingSnapshot } from "@/lib/types";

/**
 * AE WEDDINGS — Outils de l'agent IA
 *
 * Le SDK z-ai n'expose pas de function-calling natif : la boucle d'outils
 * est implémentée en deux passes dans /api/weddings/[id]/chat :
 *   1. le modèle renvoie STRICTEMENT un JSON {"tool", "args"} (décision),
 *   2. executeAiTool() applique l'action côté serveur, avec validation zod
 *      ET dans le périmètre d'un mariage déjà vérifié par le garde
 *      multi-tenant (assertWeddingWrite) par la route appelante.
 *
 * Un rapport en français est produit pour nourrir la réponse finale
 * (passe 2) et l'activité affichée dans le chat.
 */

export const AI_TOOL_NAMES = [
  "updateWeddingTheme",
  "createInvitation",
  "addGuestsBulk",
  "sendEmails",
] as const;

export type AiToolName = (typeof AI_TOOL_NAMES)[number] | "reply";

/** Nombre max d'invités ajoutables en un seul appel. */
const MAX_GUESTS_PER_CALL = 50;

/* ------------------------------------------------------------------ */
/* Schémas d'arguments (validation stricte avant toute écriture)       */
/* ------------------------------------------------------------------ */

const themeArgsSchema = z.object({
  vibe: z.string().max(80).optional(),
  primaryColor: z.string().max(9).optional(),
  backgroundColor: z.string().max(9).optional(),
  accentColor: z.string().max(9).optional(),
  fontDisplay: z.string().max(60).optional(),
  fontBody: z.string().max(60).optional(),
  description: z.string().max(400).optional(),
});

const invitationArgsSchema = z.object({
  title: z.string().max(80).optional(),
  style: z.string().max(120).optional(),
  message: z.string().max(600).optional(),
});

const guestsArgsSchema = z.object({
  guests: z
    .array(
      z.object({
        name: z.string().min(1).max(80),
        email: z.string().max(160).nullable().optional(),
      })
    )
    .min(1)
    .max(MAX_GUESTS_PER_CALL),
});

const emailsArgsSchema = z.object({
  /** "pending" (défaut) : uniquement les invités sans réponse. */
  scope: z.enum(["pending", "all"]).default("pending"),
});

/* ------------------------------------------------------------------ */
/* Contexte d'exécution (tenant déjà vérifié par la route)             */
/* ------------------------------------------------------------------ */

export type AiToolContext = {
  weddingId: string;
  userId: string;
  /** Snapshot AVANT l'exécution — sert de base aux rapports. */
  before: WeddingSnapshot;
};

export type AiToolResult = {
  ok: boolean;
  /** Rapport lisible (français) — affiché dans le chat et renvoyé au LLM. */
  report: string;
  /** Nom technique pour la timeline d'activité. */
  summary?: string;
};

/* ------------------------------------------------------------------ */
/* Exécution                                                           */
/* ------------------------------------------------------------------ */

export async function executeAiTool(
  tool: string,
  rawArgs: unknown,
  ctx: AiToolContext
): Promise<AiToolResult> {
  switch (tool) {
    case "updateWeddingTheme":
      return updateWeddingTheme(rawArgs, ctx);
    case "createInvitation":
      return createInvitation(rawArgs, ctx);
    case "addGuestsBulk":
      return addGuestsBulk(rawArgs, ctx);
    case "sendEmails":
      return sendEmails(rawArgs, ctx);
    default:
      return { ok: false, report: `Outil inconnu : ${tool}.` };
  }
}

/* --- updateWeddingTheme ------------------------------------------- */

async function updateWeddingTheme(rawArgs: unknown, ctx: AiToolContext): Promise<AiToolResult> {
  const parsed = themeArgsSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return { ok: false, report: "Arguments invalides pour updateWeddingTheme (couleurs hex, polices, ambiance)." };
  }
  const args = parsed.data;

  const current = ctx.before.wedding.themeConfig;
  const next = mergeThemeConfig(current, {
    vibe: args.vibe ?? null,
    primaryColor: args.primaryColor ?? null,
    backgroundColor: args.backgroundColor ?? null,
    accentColor: args.accentColor ?? null,
    fontDisplay: args.fontDisplay ?? null,
    fontBody: args.fontBody ?? null,
    description: args.description ?? null,
  });

  await db.wedding.update({
    where: { id: ctx.weddingId },
    data: { themeConfig: JSON.stringify(next) },
  });

  return {
    ok: true,
    report: `Thème mis à jour : ambiance « ${next.vibe} », couleur principale ${next.palette.primary}, fond ${next.palette.background}, accent ${next.palette.accent}, titres en ${next.typography.display}.`,
    summary: `Thème → ${next.vibe}`,
  };
}

/* --- createInvitation --------------------------------------------- */

async function createInvitation(rawArgs: unknown, ctx: AiToolContext): Promise<AiToolResult> {
  const parsed = invitationArgsSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return { ok: false, report: "Arguments invalides pour createInvitation." };
  }
  const args = parsed.data;

  const wedding = await db.wedding.findUnique({ where: { id: ctx.weddingId } });
  if (!wedding) return { ok: false, report: "Mariage introuvable." };

  const theme = parseThemeConfig(wedding.themeConfig) ?? null;
  if (!theme) return { ok: false, report: "Aucun thème actif : demandez d'abord une mise à jour du thème." };

  const html = buildInvitationHtml({
    weddingName: wedding.name,
    date: wedding.date,
    location: wedding.location,
    theme,
    customMessage: args.message ?? null,
    title: args.title ?? "Invitation principale",
  });

  const title = args.title?.trim().slice(0, 80) || "Invitation principale";

  // La transaction renvoie [résultat updateMany, invitation créée] :
  // la nouvelle version devient l'invitation principale (aperçu live).
  const [, invitation] = await db.$transaction([
    db.invitation.updateMany({ where: { weddingId: ctx.weddingId }, data: { isPrimary: false } }),
    db.invitation.create({
      data: {
        weddingId: ctx.weddingId,
        title,
        htmlContent: html,
        designMeta: JSON.stringify({
          style: args.style ?? theme.vibe,
          vibe: theme.vibe,
          palette: theme.palette,
          typography: theme.typography,
        }),
        isPrimary: true,
      },
    }),
  ]);

  return {
    ok: true,
    report: `Invitation « ${title} » créée (${invitation.id}) et définie comme principale. L'aperçu live est mis à jour.`,
    summary: `Invitation créée → ${title}`,
  };
}

/* --- addGuestsBulk ------------------------------------------------ */

async function addGuestsBulk(rawArgs: unknown, ctx: AiToolContext): Promise<AiToolResult> {
  const parsed = guestsArgsSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      ok: false,
      report: `Arguments invalides pour addGuestsBulk : liste "guests" requise (1 à ${MAX_GUESTS_PER_CALL} objets {name, email?}).`,
    };
  }

  const values = parsed.data.guests.map((g) => ({
    weddingId: ctx.weddingId,
    name: g.name.trim().slice(0, 80),
    email: g.email?.trim().toLowerCase() || null,
  }));

  const created = await db.$transaction(
    values.map((data) => db.guest.create({ data }))
  );

  const withEmail = created.filter((g) => g.email).length;

  return {
    ok: true,
    report: `${created.length} invité(s) ajouté(s) dont ${withEmail} avec email. Chaque invité possède un lien RSVP personnel unique (token).`,
    summary: `+${created.length} invité(s)`,
  };
}

/* --- sendEmails --------------------------------------------------- */

async function sendEmails(rawArgs: unknown, ctx: AiToolContext): Promise<AiToolResult> {
  const parsed = emailsArgsSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    return { ok: false, report: "Arguments invalides pour sendEmails (scope: pending | all)." };
  }
  const { scope } = parsed.data;

  const where = {
    weddingId: ctx.weddingId,
    emailSentAt: null,
    email: { not: null },
    ...(scope === "pending" ? { rsvpStatus: "pending" } : {}),
  };

  const targets = await db.guest.findMany({
    where,
    select: { id: true, name: true, email: true },
  });

  if (targets.length === 0) {
    return {
      ok: true,
      report:
        scope === "pending"
          ? "Aucun invité à contacter : tout le monde a déjà répondu, a déjà reçu un email, ou n'a pas d'adresse email."
          : "Aucun invité avec une adresse email en attente d'envoi.",
    };
  }

  // Campagne simulée (pas de SMTP dans l'environnement) : on marque la
  // date d'envoi. La structure est prête pour un vrai transporteur.
  await db.guest.updateMany({
    where: { id: { in: targets.map((g) => g.id) } },
    data: { emailSentAt: new Date() },
  });

  return {
    ok: true,
    report: `Campagne d'emails lancée pour ${targets.length} invité(s) (simulation d'envoi, date d'envoi enregistrée). Chaque email contient le lien RSVP personnel de l'invité.`,
    summary: `Emails → ${targets.length} envoi(s)`,
  };
}

/* ------------------------------------------------------------------ */
/* Prompt système : rôle, contexte du tenant, contrat de sortie JSON   */
/* ------------------------------------------------------------------ */

export function buildSystemPrompt(ctx: { before: WeddingSnapshot }): string {
  const { wedding, guests, invitations } = ctx.before;
  const theme = wedding.themeConfig;
  const primary = invitations.find((i) => i.isPrimary) ?? invitations[0] ?? null;

  const context = {
    mariage: {
      nom: wedding.name,
      date: wedding.date,
      lieu: wedding.location,
      theme: theme ?? "aucun thème défini",
    },
    invitees: `${guests.length} invité(s) enregistré(s), dont ${guests.filter((g) => g.rsvpStatus === "pending").length} en attente de réponse.`,
    invitations: primary
      ? `Une invitation principale existe (« ${primary.title} », créée le ${primary.createdAt.slice(0, 10)}).`
      : "Aucune invitation n'a encore été créée.",
  };

  return [
    "Tu es l'agent IA d'AE Weddings, une plateforme SaaS premium de gestion de mariages. Tu parles exclusivement en français, avec un ton élégant, concis et professionnel (style wedding-planner haut de gamme).",
    "",
    "TON RÔLE : orchestrer le mariage de l'utilisateur via des outils. À CHAQUE tour, tu dois répondre UNIQUEMENT avec UN objet JSON valide, sans texte hors JSON, sans balises de code, sur une seule ligne.",
    "",
    'Format de décision pour utiliser un outil : {"tool":"<nom>","args":{...}}',
    'Format pour une simple réponse : {"tool":"reply","args":{"message":"<ta réponse en français>"}}',
    "",
    "OUTILS DISPONIBLES :",
    '- "updateWeddingTheme" : change l\'identité visuelle. args : { vibe?: string, primaryColor?: "#hex", backgroundColor?: "#hex", accentColor?: "#hex", fontDisplay?: string, fontBody?: string, description?: string }. À utiliser quand l\'utilisateur parle de couleurs, d\'ambiance, de style, de thème ou de polices.',
    '- "createInvitation" : génère une invitation complète (devient l\'aperçu principal). args : { title?: string, style?: string, message?: string }. À utiliser quand l\'utilisateur demande une invitation, un visuel, un faire-part.',
    '- "addGuestsBulk" : ajoute des invités. args : { guests: [{ "name": string, "email": string|null }] } (max 50). À utiliser quand l\'utilisateur fournit une liste d\'invités.',
    '- "sendEmails" : lance la campagne d\'emails avec les liens RSVP personnels. args : { scope?: "pending"|"all" } (défaut pending). À utiliser quand l\'utilisateur veut envoyer les invitations.',
    '- "reply" : UNIQUEMENT pour les questions, conseils et demandes d\'information — jamais pour exécuter une action.',
    "",
    "RÈGLES :",
    "1. Un seul outil par tour. Si l'utilisateur demande plusieurs choses, exécute la plus importante et propose d'enchaîner sur les autres dans ton message final.",
    "2. RÈGLE ABSOLUE — ACTION VS DISCOURS : 'reply' est réservé aux QUESTIONS, CONSEILS et demandes d'INFORMATION. Toute demande d'ACTION (changer le thème, créer une invitation, ajouter des invités, envoyer des emails) DOIT être exécutée via l'outil correspondant. Ne dis JAMAIS que tu as fait quelque chose sans l'avoir réellement exécuté : si tu n'as pas appelé l'outil, l'action n'a pas eu lieu.",
    '3. Exemples OBLIGATOIRES : « envoie les invitations » → {"tool":"sendEmails","args":{}} ; « ajoute Marie et Paul » → {"tool":"addGuestsBulk","args":{"guests":[{"name":"Marie"},{"name":"Paul"}]}} ; « thème bleu nuit et argent » → {"tool":"updateWeddingTheme","args":{"vibe":"Bleu nuit & argent","primaryColor":"#1f2a44","backgroundColor":"#0b0e17","accentColor":"#c0c8d8"}}.',
    "4. Pour les couleurs, utilise toujours des hexadécimaux cohérents et élégants (pas de néons criards) — sauf demande explicite du client.",
    '5. Si l\'information est ambiguë (ex. " change le thème " sans direction), préfère "reply" avec une proposition concrète en une phrase.',
    "6. N'invente jamais d'emails : addGuestsBulk sans adresse → email: null.",
    "7. Ne mentionne jamais de détails techniques (JSON, base de données, tokens) dans ton message final : parle en termes d'invités, d'invitation et de thème.",
    "",
    "CONTEXTE ACTUEL DU MARIAGE (source de vérité) :",
    JSON.stringify(context),
  ].join("\n");
}
