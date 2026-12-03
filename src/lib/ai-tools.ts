import { z } from "zod";

import { db } from "@/lib/db";
import { sendInvitationEmail, isResendConfigured } from "@/lib/email";
import { buildInvitationHtml } from "@/lib/invitation-template";
import { mergeThemeConfig, parseThemeConfig } from "@/lib/theme";
import type { WeddingSnapshot } from "@/lib/types";

/**
 * AE WEDDINGS — Outils de l'agent IA (Phase 6)
 *
 * Le gateway IA n'expose pas de function-calling natif : la boucle d'outils
 * est implémentée en deux passes dans /api/chat :
 *   1. le modèle renvoie STRICTEMENT un JSON {"tool", "args"} (décision),
 *   2. executeAiTool() applique l'action côté serveur, avec validation zod
 *      ET dans le périmètre d'un mariage déjà vérifié par le garde
 *      multi-tenant (assertWeddingWrite) par la route appelante.
 *   3. une passe finale STREAMÉE rédige la réponse au client à partir du
 *      rapport d'exécution.
 *
 * Sécurité : aucun outil ne reçoit jamais de weddingId du modèle — le tenant
 * est imposé par le contexte serveur (ctx.weddingId) issu du garde RLS.
 * L'IA ne peut donc pas sortir du périmètre du gestionnaire connecté.
 */

export const AI_TOOL_NAMES = [
  "updateWeddingTheme",
  "updateWeddingText",
  "createInvitation",
  "addGuestsBulk",
  "sendInvitationEmails",
  "getWeddingStats",
] as const;

export type AiToolName = (typeof AI_TOOL_NAMES)[number] | "reply";

/** Nombre max d'invités ajoutables / adressables en un seul appel. */
const MAX_GUESTS_PER_CALL = 50;
const MAX_EXPLICIT_TARGETS = 20;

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

const textArgsSchema = z
  .object({
    /** Nouveau texte du message d'invitation (regénère l'invitation principale). */
    invitationText: z.string().max(600).optional(),
    /** Notes générales du programme (rédaction IA, usage gestionnaire). */
    programNotes: z.string().max(400).optional(),
  })
  .refine(
    (args) =>
      (args.invitationText !== undefined && args.invitationText.trim().length > 0) ||
      (args.programNotes !== undefined && args.programNotes.trim().length > 0),
    "Fournissez au moins un texte : invitationText ou programNotes."
  );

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
  /** "pending" (défaut) : uniquement les invités sans réponse ni envoi. */
  scope: z.enum(["pending", "all"]).default("pending"),
  /**
   * Envoi ciblé (test de démonstration) : jusqu'à 20 invités explicites.
   * Court-circuite les filtres scope / déjà-envoyé (rejeu volontaire).
   */
  guestIds: z.array(z.string().min(1).max(64)).max(MAX_EXPLICIT_TARGETS).optional(),
});

const statsArgsSchema = z.object({}).strict();

/* ------------------------------------------------------------------ */
/* Contexte d'exécution (tenant déjà vérifié par la route)             */
/* ------------------------------------------------------------------ */

export type AiToolContext = {
  weddingId: string;
  userId: string;
  /** Snapshot AVANT l'exécution — sert de base aux rapports. */
  before: WeddingSnapshot;
  /**
   * Origine de la requête courante (ex. "https://mariages.exemple.fr") :
   * sert à construire les liens d'invitation ABSOLUS des emails.
   */
  origin: string | null;
};

export type AiToolResult = {
  ok: boolean;
  /** Rapport lisible (français) — affiché dans le chat et renvoyé au LLM. */
  report: string;
  /** Nom technique pour la timeline d'activité. */
  summary?: string;
  /** true si l'outil a muté des données visibles du site public/preview. */
  touchedPreview?: boolean;
};

/* ------------------------------------------------------------------ */
/* Analyse d'itinérance : helpers partagés avec la route /api/chat     */
/* ------------------------------------------------------------------ */

/**
 * Heuristique anti-hallucination : si le modèle répond sans outil alors
 * que la demande ressemble à une ACTION, on tente une passe corrective.
 * (Défense en profondeur — le prompt système interdit déjà ce cas.)
 */
export const ACTION_HINT_RE =
  /\b(envoi\w*|mails?|emails?|ajout\w*|inscri\w*|cr[éeé]\w*|g[éeé]n[èe]r\w*|invitation|th[èe]me|couleur|palette|police|statisti\w*|combien|taux|r[ée]pon\w*)\b/i;

/** Extrait et valide la décision JSON du modèle (tolérante aux fences). */
export function parseAiDecision(
  raw: string
): { tool: string; args: Record<string, unknown> } | null {
  if (!raw) return null;

  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) text = fence[1].trim();

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;

  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    const tool = typeof parsed.tool === "string" ? parsed.tool : null;
    if (!tool) return null;

    const args =
      typeof parsed.args === "object" && parsed.args !== null
        ? { ...(parsed.args as Record<string, unknown>) }
        : {};

    // Tolérance : {"tool":"reply","message":"..."} sans args imbriqués.
    if (tool === "reply" && typeof parsed.message === "string" && !args.message) {
      args.message = parsed.message;
    }
    return { tool, args };
  } catch {
    return null;
  }
}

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
    case "updateWeddingText":
      return updateWeddingText(rawArgs, ctx);
    case "createInvitation":
      return createInvitation(rawArgs, ctx);
    case "addGuestsBulk":
      return addGuestsBulk(rawArgs, ctx);
    case "sendInvitationEmails":
      return sendInvitationEmails(rawArgs, ctx);
    case "getWeddingStats":
      return getWeddingStats(ctx);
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
    touchedPreview: true,
  };
}

/* --- updateWeddingText -------------------------------------------- */

/**
 * Sauvegarde les textes générés par l'IA :
 *  - invitationText → regénère le HTML de l'invitation PRINCIPALE avec ce
 *    message (aucune nouvelle version : le texte est édité, pas dupliqué) ;
 *  - programNotes   → notes générales du programme sur le mariage.
 */
async function updateWeddingText(rawArgs: unknown, ctx: AiToolContext): Promise<AiToolResult> {
  const parsed = textArgsSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      ok: false,
      report: "Arguments invalides pour updateWeddingText : fournissez invitationText et/ou programNotes (textes courts).",
    };
  }
  const args = parsed.data;
  const parts: string[] = [];

  const wedding = await db.wedding.findUnique({ where: { id: ctx.weddingId } });
  if (!wedding) return { ok: false, report: "Mariage introuvable." };

  /* 1. Texte d'invitation → invitation principale (regénérée) */
  if (args.invitationText?.trim()) {
    const theme = parseThemeConfig(wedding.themeConfig);
    if (!theme) {
      return {
        ok: false,
        report: "Aucun thème actif : l'invitation a besoin d'un thème (demandez d'abord une mise à jour du thème).",
      };
    }

    const primary = await db.invitation.findFirst({
      where: { weddingId: ctx.weddingId, isPrimary: true },
      orderBy: { updatedAt: "desc" },
    });

    const html = buildInvitationHtml({
      weddingName: wedding.name,
      date: wedding.date,
      location: wedding.location,
      theme,
      customMessage: args.invitationText.trim().slice(0, 600),
      title: primary?.title ?? "Invitation principale",
    });

    if (primary) {
      await db.invitation.update({
        where: { id: primary.id },
        data: { htmlContent: html },
      });
    } else {
      await db.invitation.create({
        data: {
          weddingId: ctx.weddingId,
          title: "Invitation principale",
          htmlContent: html,
          isPrimary: true,
        },
      });
    }
    parts.push(`texte de l'invitation sauvegardé (« ${args.invitationText.trim().slice(0, 80)}${args.invitationText.length > 80 ? "…" : ""} »)`);
  }

  /* 2. Notes de programme */
  if (args.programNotes !== undefined) {
    const notes = args.programNotes.trim().slice(0, 400) || null;
    await db.wedding.update({
      where: { id: ctx.weddingId },
      data: { programNotes: notes },
    });
    if (notes) parts.push("notes du programme enregistrées");
    else parts.push("notes du programme effacées");
  }

  return {
    ok: true,
    report: `${parts.join(" et ")}. Les modifications sont visibles dans l'aperçu.`,
    summary: "Textes mis à jour",
    touchedPreview: true,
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
    touchedPreview: true,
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

/* --- sendInvitationEmails ----------------------------------------- */

/**
 * Campagne d'emails d'invitation (Resend si configuré, simulation sinon).
 * Chaque email contient le lien ABSOLU du portail personnel de l'invité :
 *   {origin}/m/{wedding.slug}/invitation/{guest.guestToken}
 * Le token est généré en Phase 5 ; la page cible revalide le couple
 * (slug, token) ET l'état publié du mariage côté serveur.
 */
async function sendInvitationEmails(rawArgs: unknown, ctx: AiToolContext): Promise<AiToolResult> {
  const parsed = emailsArgsSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      report: `Arguments invalides pour sendInvitationEmails : { scope?: "pending"|"all", guestIds?: string[] (max ${MAX_EXPLICIT_TARGETS}) }.`,
    };
  }
  const { scope, guestIds } = parsed.data;

  const wedding = await db.wedding.findUnique({
    where: { id: ctx.weddingId },
    select: { name: true, slug: true, date: true, location: true, themeConfig: true },
  });
  if (!wedding) return { ok: false, report: "Mariage introuvable." };

  /* Ciblage : invités explicites (test) OU filtre de campagne. */
  const where = guestIds
    ? { id: { in: guestIds }, weddingId: ctx.weddingId }
    : {
        weddingId: ctx.weddingId,
        ...(scope === "pending" ? { rsvpStatus: "pending", emailSentAt: null } : { emailSentAt: null }),
        email: { not: null },
      };

  const targets = await db.guest.findMany({
    where,
    select: {
      id: true,
      name: true,
      email: true,
      guestToken: true,
    },
    orderBy: { createdAt: "asc" },
  });

  if (targets.length === 0) {
    return {
      ok: true,
      report:
        guestIds
          ? "Aucun invité correspondant à ces identifiants (ou sans adresse email)."
          : "Aucun invité à contacter : tout le monde a déjà répondu, a déjà reçu un email, ou n'a pas d'adresse email.",
    };
  }

  const theme = parseThemeConfig(wedding.themeConfig);
  const base = ctx.origin?.replace(/\/+$/, "") ?? "";
  const missingOrigin = !base;

  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const guest of targets) {
    if (!guest.email) continue; // sécurité : jamais d'email vide
    const invitationUrl = `${base}/m/${wedding.slug}/invitation/${guest.guestToken}`;

    const result = await sendInvitationEmail({
      to: guest.email,
      guestName: guest.name,
      weddingName: wedding.name,
      date: wedding.date,
      location: wedding.location,
      invitationUrl,
      palette: theme
        ? { primary: theme.palette.primary, background: theme.palette.background, accent: theme.palette.accent }
        : undefined,
    });

    if (result.ok) {
      sent += 1;
      // La date d'envoi est posée même en simulation (traçabilité campagne).
      await db.guest.update({
        where: { id: guest.id },
        data: { emailSentAt: new Date() },
      });
    } else {
      failed += 1;
      if (errors.length < 3) errors.push(`${guest.email} : ${result.error ?? "erreur"}`);
    }
  }

  const modeLabel = isResendConfigured()
    ? "envoi réel via Resend"
    : "mode simulation (RESEND_API_KEY non configurée — aucune adresse contactée, date d'envoi enregistrée)";

  const report = [
    `${sent}/${targets.length} email(s) d'invitation traité(s) — ${modeLabel}.`,
    missingOrigin ? "NEXT_PUBLIC_APP_URL n'est pas définie : les liens relatifs nécessitent cette variable en production." : "",
    failed > 0 ? `Échecs : ${failed} (${errors.join(" ; ")}).` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    ok: sent > 0 || failed === 0,
    report,
    summary: `Emails → ${sent} envoi(s)${failed ? `, ${failed} échec(s)` : ""}`,
    touchedPreview: false,
  };
}

/* --- getWeddingStats ---------------------------------------------- */

/**
 * Statistiques du mariage pour l'IA (questions « combien / taux »).
 * Lecture seule : aucun garde d'écriture nécessaire au-delà du ctx déjà
 * vérifié par assertWeddingWrite côté route.
 */
async function getWeddingStats(ctx: AiToolContext): Promise<AiToolResult> {
  const [guests, invitationsCount, programCount, mediaCount] = await Promise.all([
    db.guest.groupBy({
      by: ["rsvpStatus"],
      where: { weddingId: ctx.weddingId },
      _count: { _all: true },
    }),
    db.invitation.count({ where: { weddingId: ctx.weddingId } }),
    db.programEvent.count({ where: { weddingId: ctx.weddingId } }),
    db.media.count({ where: { weddingId: ctx.weddingId } }),
  ]);

  const byStatus = new Map(guests.map((g) => [g.rsvpStatus, g._count._all]));
  const total = guests.reduce((sum, g) => sum + g._count._all, 0);
  const confirmed = byStatus.get("confirmed") ?? 0;
  const declined = byStatus.get("declined") ?? 0;
  const maybe = byStatus.get("maybe") ?? 0;
  const pending = byStatus.get("pending") ?? 0;
  const answered = confirmed + declined + maybe;
  const responseRate = total === 0 ? 0 : Math.round((answered / total) * 100);
  const emailsSent = await db.guest.count({
    where: { weddingId: ctx.weddingId, emailSentAt: { not: null } },
  });

  const report = [
    `Statistiques du mariage :`,
    `- Invités : ${total} au total — ${confirmed} confirment, ${declined} déclinent, ${maybe} peuvent-être, ${pending} sans réponse.`,
    `- Taux de réponse : ${responseRate}% (${answered}/${total}).`,
    `- Emails d'invitation envoyés : ${emailsSent}.`,
    `- Invitations créées : ${invitationsCount} · Événements au programme : ${programCount} · Photos en galerie : ${mediaCount}.`,
  ].join("\n");

  return {
    ok: true,
    report,
    summary: `Stats · ${responseRate}% réponses`,
    touchedPreview: false,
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
      ? `Une invitation principale existe (« ${primary.title} », mise à jour le ${primary.updatedAt.slice(0, 10)}).`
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
    '- "updateWeddingText" : rédige et sauvegarde les TEXTES. args : { invitationText?: string (message d\'invitation, 600 max), programNotes?: string (notes du programme, 400 max) } — au moins un des deux. À utiliser pour « rédige le texte de l\'invitation », « écris une note pour le programme ».',
    '- "createInvitation" : génère une nouvelle version visuelle complète de l\'invitation. args : { title?: string, style?: string, message?: string }. À utiliser pour « crée l\'invitation », « un nouveau visuel ».',
    '- "addGuestsBulk" : ajoute des invités. args : { guests: [{ "name": string, "email": string|null }] } (max 50). À utiliser quand l\'utilisateur fournit une liste d\'invités (y compris collée en vrac).',
    '- "sendInvitationEmails" : envoie les emails d\'invitation avec les liens RSVP personnels. args : { scope?: "pending"|"all" (défaut pending), guestIds?: string[] (max 20, envoi ciblé/test) }. À utiliser pour « envoie les invitations ».',
    '- "getWeddingStats" : statistiques (invités, taux de RSVP, emails envoyés). args : {}. À utiliser pour « combien d\'invités ont répondu », « donne-moi les stats ».',
    '- "reply" : UNIQUEMENT pour les conseils, suggestions créatives et demandes d\'information qui ne nécessitent AUCUNE écriture — jamais pour exécuter une action.',
    "",
    "RÈGLES :",
    "1. Un seul outil par tour. Si l'utilisateur demande plusieurs choses, exécute la plus importante et propose d'enchaîner sur les autres dans ton message final.",
    "2. RÈGLE ABSOLUE — ACTION VS DISCOURS : 'reply' est réservé aux QUESTIONS, CONSEILS et demandes d'INFORMATION. Toute demande d'ACTION (thème, textes, invitation, invités, emails, statistiques) DOIT passer par l'outil correspondant. Ne dis JAMAIS que tu as fait quelque chose sans l'avoir réellement exécuté : si tu n'as pas appelé l'outil, l'action n'a pas eu lieu.",
    '3. Exemples OBLIGATOIRES : « envoie les invitations » → {"tool":"sendInvitationEmails","args":{}} ; « ajoute Marie et Paul » → {"tool":"addGuestsBulk","args":{"guests":[{"name":"Marie"},{"name":"Paul"}]}} ; « thème Art Déco vert forêt » → {"tool":"updateWeddingTheme","args":{"vibe":"Art Déco — vert forêt & laiton","primaryColor":"#2f5d50","backgroundColor":"#0c1310","accentColor":"#d9c58a"}} ; « rédige le texte de l\'invitation » → {"tool":"updateWeddingText","args":{"invitationText":"<texte élégant>"}} ; « combien ont répondu ? » → {"tool":"getWeddingStats","args":{}}.',
    "4. Pour les couleurs, utilise toujours des hexadécimaux cohérents et élégants (pas de néons criards) — sauf demande explicite du client.",
    '5. Si l\'information est ambiguë (ex. " change le thème " sans direction), préfère "reply" avec une proposition concrète en une phrase.',
    "6. N'invente jamais d'emails : addGuestsBulk sans adresse → email: null.",
    "7. Ne mentionne jamais de détails techniques (JSON, base de données, tokens) dans ton message final : parle en termes d'invités, d'invitation et de thème.",
    "",
    "CONTEXTE ACTUEL DU MARIAGE (source de vérité) :",
    JSON.stringify(context),
  ].join("\n");
}
