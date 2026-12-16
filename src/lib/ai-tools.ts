import { z } from "zod";

import { db } from "@/lib/db";
import { sendInvitationEmail, isResendConfigured } from "@/lib/email";
import { buildInvitationHtml } from "@/lib/invitation-template";
import { mergeThemeConfig, parseThemeConfig } from "@/lib/theme";
import { computeHouseholdRsvpStatus } from "@/lib/api-helpers";
import { ApiError } from "@/lib/tenancy";
import {
  addGuestToHousehold,
  createHouseholdWithGuests,
  getHouseholdRsvpStatus,
  moveHouseholdToTable,
  reconcileHouseholdTables,
} from "@/lib/households";
import type { HouseholdRsvpStatus, WeddingSnapshot } from "@/lib/types";

/**
 * AE WEDDINGS — Outils de l'agent IA (Phase 6 + Phase 7.5-6 foyers)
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
 *
 * Phase 7.5-6 : les outils foyers sont des WRAPPERS fins sur les Server
 * Actions de @/lib/households (aucune logique dupliquée) ; les erreurs
 * ApiError (400/404/409) sont converties en rapports lisibles avec
 * suggestions (tables / foyers disponibles) pour auto-correction du LLM.
 * `deleteHousehold` est VOLONTAIREMENT non exposé (sécurité — règle 7.5-6).
 */

export const AI_TOOL_NAMES = [
  "updateWeddingTheme",
  "updateWeddingText",
  "createInvitation",
  "addGuestsBulk",
  "sendInvitationEmails",
  "getWeddingStats",
  "moveHouseholdToTable",
  "reconcileHouseholdTables",
  "getHouseholdRsvpStatus",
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

/**
 * Élément de la liste addGuestsBulk — DEUX formats acceptés (Phase 7.5-6,
 * rétrocompatibilité Phase 6) :
 *  · plat     : { name, email? }        → invité individuel (orphelin, sans foyer)
 *  · foyer    : { householdName, members: [{ name, email?, isChild?, age? }] }
 *    → foyer créé via createHouseholdWithGuests, OU enrichi via
 *      addGuestToHousehold si un foyer du même nom existe déjà (trim +
 *      insensible à la casse) ; ambiguïté (>1 foyer homonyme) → ApiError 400.
 *  · isPrimary fourni par le modèle est accepté puis IGNORÉ (invariant 3b :
 *    le premier membre du payload devient le contact du foyer).
 */
const flatGuestSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().max(160).nullable().optional(),
  isPrimary: z.boolean().optional(),
});

const householdMemberSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().max(160).nullable().optional(),
  isPrimary: z.boolean().optional(),
  isChild: z.boolean().optional(),
  age: z.number().int().min(0).max(120).nullable().optional(),
});

const householdBlockSchema = z.object({
  householdName: z.string().min(1).max(100),
  members: z.array(householdMemberSchema).min(1).max(20),
});

const guestItemSchema = z.union([flatGuestSchema, householdBlockSchema]);

const guestsArgsSchema = z.object({
  guests: z
    .array(guestItemSchema)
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

/* --- Outils foyers (Phase 7.5-6) ---------------------------------- */

/**
 * moveHouseholdToTable : déplace TOUT un foyer vers une table (1-30) ou le
 * libère (null). L'IA référence le foyer par `householdId` OU `householdName`
 * (résolution id d'abord, nom ensuite — ambiguïté → ApiError 409).
 */
const householdMoveArgsSchema = z
  .object({
    householdId: z.string().min(1).max(64).optional(),
    householdName: z.string().min(1).max(100).optional(),
    tableNumber: z
      .number()
      .int()
      .min(1, "Le numéro de table doit être au moins 1.")
      .max(30, "Le numéro de table ne peut pas dépasser 30.")
      .nullable(),
  })
  .refine(
    (args) => Boolean(args.householdId || args.householdName),
    "Indiquez householdId ou householdName pour désigner le foyer."
  );

/**
 * getHouseholdRsvpStatus : statut RSVP agrégé d'un foyer (id OU nom).
 */
const householdRsvpArgsSchema = z
  .object({
    householdId: z.string().min(1).max(64).optional(),
    householdName: z.string().min(1).max(100).optional(),
  })
  .refine(
    (args) => Boolean(args.householdId || args.householdName),
    "Indiquez householdId ou householdName pour désigner le foyer."
  );

/** reconcileHouseholdTables : aucun argument. */
const householdReconcileArgsSchema = z.object({}).strict();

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
  /**
   * Phase 7.5-6 (A3) : charge utile STRUCTURÉE côté serveur uniquement —
   * assertions de tests et diagnostics. JAMAIS sérialisée dans les events
   * SSE (la route déstructure explicitement ok/report/summary).
   */
  data?: Record<string, unknown>;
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
  /\b(envoi\w*|mails?|emails?|ajout\w*|inscri\w*|cr[éeé]\w*|g[éeé]n[èe]r\w*|invitation|th[èe]me|couleur|palette|police|statisti\w*|combien|taux|r[ée]pon\w*|plac\w*|table|foyer|famille\w*|r[éeé]unif\w*)\b/i;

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
  // A2 : tout nom hors AI_TOOL_NAMES (y compris `deleteHousehold` que le
  // modèle peut halluciner) est rejeté avec la liste des outils disponibles.
  if (!(AI_TOOL_NAMES as readonly string[]).includes(tool)) {
    return {
      ok: false,
      report: `Outil inconnu : ${tool}. Outils disponibles : ${AI_TOOL_NAMES.join(", ")}.`,
    };
  }

  // Filet de sécurité : aucune ApiError (400/403/404/409) ne remonte au flux
  // SSE — elle devient un rapport lisible que le LLM peut auto-corriger.
  try {
    switch (tool) {
      case "updateWeddingTheme":
        return await updateWeddingTheme(rawArgs, ctx);
      case "updateWeddingText":
        return await updateWeddingText(rawArgs, ctx);
      case "createInvitation":
        return await createInvitation(rawArgs, ctx);
      case "addGuestsBulk":
        return await addGuestsBulk(rawArgs, ctx);
      case "sendInvitationEmails":
        return await sendInvitationEmails(rawArgs, ctx);
      case "getWeddingStats":
        return await getWeddingStats(ctx);
      case "moveHouseholdToTable":
        return await aiMoveHouseholdToTable(rawArgs, ctx);
      case "reconcileHouseholdTables":
        return await aiReconcileHouseholdTables(rawArgs, ctx);
      case "getHouseholdRsvpStatus":
        return await aiGetHouseholdRsvpStatus(rawArgs, ctx);
      default:
        return {
          ok: false,
          report: `Outil inconnu : ${tool}. Outils disponibles : ${AI_TOOL_NAMES.join(", ")}.`,
        };
    }
  } catch (error) {
    if (error instanceof ApiError) {
      return { ok: false, report: error.message };
    }
    console.error("[ai-tools] erreur inattendue :", tool, error);
    return {
      ok: false,
      report: "Erreur inattendue lors de l'exécution de l'outil. Réessayez.",
    };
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

/**
 * Liste les foyers du mariage (id + nom) — utilisée pour la résolution par
 * nom ET les suggestions d'erreur. Le tri/la comparaison insensible à la
 * casse est fait EN JS (SQLite ne supporte pas `mode: "insensitive"` de
 * Prisma ; comportement identique sur PostgreSQL en prod).
 */
async function listHouseholdNames(weddingId: string): Promise<string[]> {
  const rows = await db.household.findMany({
    where: { weddingId },
    select: { name: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => r.name);
}

/**
 * Résolution d'un foyer par ID (prioritaire) OU par nom (trim + insensible
 * à la casse). A1 : plus d'un foyer homonyme → ApiError 409 avec la liste
 * des IDs (le wrapper convertit en rapport lisible pour le LLM).
 */
async function resolveHouseholdForAi(
  weddingId: string,
  ref: { householdId?: string; householdName?: string }
): Promise<{ id: string; name: string }> {
  // 1) Par ID — introuvable/hors-tenant → 404 UNIFORME avec suggestions.
  if (ref.householdId) {
    const byId = await db.household.findFirst({
      where: { id: ref.householdId, weddingId },
      select: { id: true, name: true },
    });
    if (byId) return byId;
    const names = await listHouseholdNames(weddingId);
    throw new ApiError(
      404,
      `Foyer introuvable pour cet ID. Foyers disponibles : ${names.join(", ") || "aucun"}.`
    );
  }

  // 2) Par nom — comparaison JS trim + lowercase (portable SQLite/PG).
  const wanted = (ref.householdName ?? "").trim().toLowerCase();
  const rows = await db.household.findMany({
    where: { weddingId },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
  });
  const matches = rows.filter((r) => r.name.trim().toLowerCase() === wanted);

  if (matches.length === 0) {
    const names = await listHouseholdNames(weddingId);
    throw new ApiError(
      404,
      `Aucun foyer nommé « ${ref.householdName?.trim()} ». Foyers disponibles : ${names.join(", ") || "aucun"}.`
    );
  }
  if (matches.length > 1) {
    throw new ApiError(
      409,
      `Ambiguïté : ${matches.length} foyers nommés « ${matches[0].name} ». Utilisez les IDs : ${matches.map((m) => m.id).join(", ")}.`
    );
  }
  return matches[0];
}

/**
 * Ajout d'invités en masse — DEUX formats (Phase 7.5-6, rétrocompat) :
 *  · plat {name, email?} → invité individuel (orphelin, chemin Phase 6) ;
 *  · foyer {householdName, members} → createHouseholdWithGuests (nouveau
 *    foyer) OU addGuestToHousehold par membre si un foyer du même nom
 *    existe déjà (D-A2) ; >1 homonyme → ApiError 400 (A1) avec les IDs.
 *
 * Sécurité : toute écriture passe par les Server Actions de
 * @/lib/households (assertWeddingWrite en première ligne) — zéro logique
 * dupliquée. Le total des membres est plafonné à MAX_GUESTS_PER_CALL.
 */
async function addGuestsBulk(rawArgs: unknown, ctx: AiToolContext): Promise<AiToolResult> {
  const parsed = guestsArgsSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      ok: false,
      report: `Arguments invalides pour addGuestsBulk : liste "guests" requise (1 à ${MAX_GUESTS_PER_CALL} éléments) — chaque élément est {name, email?} (invité individuel) OU {householdName, members:[{name, email?, isChild?, age?}]} (foyer).`,
    };
  }

  const items = parsed.data.guests;
  const totalMembers = items.reduce(
    (sum, item) => sum + ("householdName" in item ? item.members.length : 1),
    0
  );
  if (totalMembers > MAX_GUESTS_PER_CALL) {
    return {
      ok: false,
      report: `Trop d'invités en un appel (${totalMembers}) : le maximum est ${MAX_GUESTS_PER_CALL} par demande.`,
    };
  }

  let createdHouseholds = 0;
  let mergedIntoExisting = 0;
  let householdMembers = 0;
  const orphanRows: { weddingId: string; name: string; email: string | null }[] = [];
  const notes: string[] = [];

  for (const item of items) {
    if ("householdName" in item) {
      const wanted = item.householdName.trim();
      const rows = await db.household.findMany({
        where: { weddingId: ctx.weddingId },
        select: { id: true, name: true },
        orderBy: { createdAt: "asc" },
      });
      const matches = rows.filter(
        (r) => r.name.trim().toLowerCase() === wanted.toLowerCase()
      );

      if (matches.length === 0) {
        // Nouveau foyer — via la Server Action 3b (garde + Zod inclus).
        const household = await createHouseholdWithGuests(ctx.userId, ctx.weddingId, {
          name: wanted.slice(0, 100),
          guests: item.members.map((m) => ({
            name: m.name.trim().slice(0, 80),
            email: m.email ?? null,
            isChild: m.isChild ?? false,
            age: m.age ?? null,
          })),
        });
        createdHouseholds += 1;
        householdMembers += household.guests.length;
        const children = household.guests.filter((g) => g.isChild).length;
        notes.push(
          `foyer « ${household.name} » créé avec ${household.guests.length} membre(s)${children > 0 ? ` dont ${children} enfant(s)` : ""}`
        );
      } else if (matches.length === 1) {
        // D-A2 : foyer existant du même nom → ajout des membres (pas de doublon).
        for (const m of item.members) {
          await addGuestToHousehold(ctx.userId, ctx.weddingId, matches[0].id, {
            name: m.name.trim().slice(0, 80),
            email: m.email ?? null,
            isChild: m.isChild ?? false,
            age: m.age ?? null,
          });
          householdMembers += 1;
        }
        mergedIntoExisting += 1;
        notes.push(
          `${item.members.length} membre(s) ajouté(s) au foyer existant « ${matches[0].name} »`
        );
      } else {
        // A1 : ambiguïté → ApiError 400 avec les IDs (catchée par executeAiTool).
        throw new ApiError(
          400,
          `Plusieurs foyers correspondent à « ${matches[0].name} ». Précisez par ID : ${matches.map((m) => m.id).join(", ")}.`
        );
      }
    } else {
      // Format plat : invité individuel — comportement Phase 6 inchangé.
      orphanRows.push({
        weddingId: ctx.weddingId,
        name: item.name.trim().slice(0, 80),
        email: item.email?.trim().toLowerCase() || null,
      });
    }
  }

  const orphans =
    orphanRows.length > 0
      ? await db.$transaction(orphanRows.map((data) => db.guest.create({ data })))
      : [];

  const createdGuests = householdMembers + orphans.length;
  const parts: string[] = [];
  if (createdHouseholds > 0) parts.push(`${createdHouseholds} foyer(s) créé(s)`);
  if (mergedIntoExisting > 0) parts.push(`${mergedIntoExisting} foyer(s) existant(s) enrichi(s)`);
  if (orphans.length > 0) parts.push(`${orphans.length} invité(s) individuel(s) ajouté(s)`);
  const report = `${parts.join(" et ") || "aucun ajout"} — ${createdGuests} invité(s) au total. Chaque invité possède un lien RSVP personnel unique (token).${
    notes.length > 0 ? ` Détail : ${notes.join(" ; ")}.` : ""
  }`;

  return {
    ok: true,
    report,
    summary: `+${createdGuests} invité(s)${createdHouseholds > 0 ? ` (+${createdHouseholds} foyer(s))` : ""}`,
    data: {
      createdHouseholds,
      mergedIntoExisting,
      orphans: orphans.length,
      createdGuests,
      householdMembers,
    },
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

/* --- Outils foyers (Phase 7.5-6) — wrappers sur @/lib/households -- */

/**
 * Déplace tout un foyer vers une table (ou le libère, tableNumber null).
 * Résolution id d'abord, nom ensuite (A1 : ambiguïté → 409). Les erreurs
 * de la Server Action sont enrichies de suggestions utiles au LLM :
 *  · 400 « Table X introuvable » → liste des tables du mariage ;
 *  · 404 « Foyer introuvable »   → liste des foyers du mariage.
 *
 * NOTE (A4) : la Server Action n'empêche PAS le surbooking (décision 3d —
 * elle assigne quand même) ; la demande de confirmation est une règle de
 * PROMPT (cf. buildSystemPrompt), pas une contrainte serveur.
 */
async function aiMoveHouseholdToTable(rawArgs: unknown, ctx: AiToolContext): Promise<AiToolResult> {
  const parsed = householdMoveArgsSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      ok: false,
      report:
        "Arguments invalides pour moveHouseholdToTable : { householdId?, householdName?, tableNumber: number (1-30) | null }. Indiquez au moins un identifiant de foyer ; tableNumber null désaffecte le foyer.",
    };
  }

  try {
    // 1) Résolution du foyer (id OU nom) — 404 avec suggestions si absent.
    const household = await resolveHouseholdForAi(ctx.weddingId, parsed.data);

    // 2) Déplacement via la Server Action 3d (garde + Zod + transaction).
    const result = await moveHouseholdToTable(
      ctx.userId,
      ctx.weddingId,
      household.id,
      parsed.data.tableNumber
    );

    const target = parsed.data.tableNumber;
    const action =
      target === null ? "libéré de toute table" : `placé à la table ${target}`;
    return {
      ok: true,
      report: `Foyer « ${household.name} » : ${result.updatedGuestCount} membre(s) ${action}.`,
      summary:
        target === null
          ? `Foyer ${household.name} désaffecté`
          : `Foyer ${household.name} → table ${target}`,
      data: { householdId: household.id, householdName: household.name, tableNumber: target, updatedGuestCount: result.updatedGuestCount },
    };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 400 && error.message.toLowerCase().includes("table")) {
        const tables = await db.weddingTable.findMany({
          where: { weddingId: ctx.weddingId },
          select: { number: true },
          orderBy: { number: "asc" },
        });
        return {
          ok: false,
          report: `${error.message} Tables disponibles : ${tables.map((t) => t.number).join(", ") || "aucune"}.`,
        };
      }
      if (error.status === 404) {
        const names = await listHouseholdNames(ctx.weddingId);
        return {
          ok: false,
          report: `${error.message} Foyers disponibles : ${names.join(", ") || "aucun"}.`,
        };
      }
      return { ok: false, report: error.message };
    }
    throw error;
  }
}

/**
 * Réunifie les foyers dispersés (wrapper sur l'action Étape 5 — règle A5
 * incluse : la table du membre principal est la référence).
 */
async function aiReconcileHouseholdTables(
  rawArgs: unknown,
  ctx: AiToolContext
): Promise<AiToolResult> {
  const parsed = householdReconcileArgsSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      report: "reconcileHouseholdTables ne prend aucun argument ({}) — il réunifie TOUS les foyers dispersés du mariage.",
    };
  }

  const { reconciledHouseholds } = await reconcileHouseholdTables(ctx.userId, ctx.weddingId);
  if (reconciledHouseholds === 0) {
    return {
      ok: true,
      report: "Aucun foyer dispersé : les placements sont déjà cohérents.",
      summary: "Réunification : 0 foyer",
      data: { reconciledHouseholds: 0 },
    };
  }
  return {
    ok: true,
    report: `${reconciledHouseholds} foyer(s) dispersé(s) réuni(s) : chaque foyer concerné est maintenant sur une seule table.`,
    summary: `Réunification → ${reconciledHouseholds} foyer(s)`,
    data: { reconciledHouseholds },
  };
}

/**
 * Statut RSVP agrégé d'un foyer — wrapper sur l'action 3c (calcul à la
 * volée, 404 uniforme). Résolution id OU nom (A1 : ambiguïté → 409).
 */
async function aiGetHouseholdRsvpStatus(
  rawArgs: unknown,
  ctx: AiToolContext
): Promise<AiToolResult> {
  const parsed = householdRsvpArgsSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      ok: false,
      report:
        "Arguments invalides pour getHouseholdRsvpStatus : { householdId?, householdName? } — indiquez au moins un identifiant de foyer.",
    };
  }

  try {
    const household = await resolveHouseholdForAi(ctx.weddingId, parsed.data);
    const status = await getHouseholdRsvpStatus(ctx.userId, ctx.weddingId, household.id);
    const statusLabels: Record<HouseholdRsvpStatus, string> = {
      all_confirmed: "tous les membres ont confirmé",
      partial: "confirmation partielle",
      none_confirmed: "aucune confirmation pour l'instant",
      all_declined: "tous les membres ont décliné",
    };
    return {
      ok: true,
      report: `Foyer « ${household.name} » : ${statusLabels[status.status]} — ${status.confirmedCount}/${status.totalCount} confirment, ${status.declinedCount} déclinent, ${status.pendingCount} sans réponse ferme.`,
      summary: `Foyer ${household.name} : ${status.status}`,
      data: { householdId: household.id, householdName: household.name, ...status },
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      const names = await listHouseholdNames(ctx.weddingId);
      return {
        ok: false,
        report: `${error.message} Foyers disponibles : ${names.join(", ") || "aucun"}.`,
      };
    }
    throw error;
  }
}

/* --- getWeddingStats ---------------------------------------------- */

/**
 * Statistiques du mariage pour l'IA (questions « combien / taux »).
 * Lecture seule : aucun garde d'écriture nécessaire au-delà du ctx déjà
 * vérifié par assertWeddingWrite côté route.
 *
 * Phase 7.5-6 (D-C) : enrichissement FOYERS — totalHouseholds,
 * householdsByStatus (via computeHouseholdRsvpStatus réutilisé, jamais
 * dupliqué), childrenCount, mealChoiceBreakdown. Les champs existants du
 * rapport sont inchangés (rétrocompatibilité).
 */
async function getWeddingStats(ctx: AiToolContext): Promise<AiToolResult> {
  const [guests, invitationsCount, programCount, mediaCount, householdRows, childrenCount, mealRows] =
    await Promise.all([
      db.guest.groupBy({
        by: ["rsvpStatus"],
        where: { weddingId: ctx.weddingId },
        _count: { _all: true },
      }),
      db.invitation.count({ where: { weddingId: ctx.weddingId } }),
      db.programEvent.count({ where: { weddingId: ctx.weddingId } }),
      db.media.count({ where: { weddingId: ctx.weddingId } }),
      db.household.findMany({
        where: { weddingId: ctx.weddingId },
        select: { guests: { select: { rsvpStatus: true } } },
      }),
      db.guest.count({ where: { weddingId: ctx.weddingId, isChild: true } }),
      db.guest.groupBy({
        by: ["mealChoice"],
        where: { weddingId: ctx.weddingId },
        _count: { _all: true },
      }),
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

  /* Foyers : statut agrégé de CHAQUE foyer recalculé à la volée (invariant
     7.5 : jamais stocké) via computeHouseholdRsvpStatus (3a) réutilisé. */
  const householdsByStatus: Record<HouseholdRsvpStatus, number> = {
    all_confirmed: 0,
    partial: 0,
    none_confirmed: 0,
    all_declined: 0,
  };
  for (const household of householdRows) {
    const statuses = household.guests.map((g) =>
      (["pending", "confirmed", "declined", "maybe"] as const).includes(
        g.rsvpStatus as "pending"
      )
        ? (g.rsvpStatus as "confirmed" | "declined" | "maybe" | "pending")
        : "pending"
    );
    householdsByStatus[computeHouseholdRsvpStatus(statuses)] += 1;
  }
  const totalHouseholds = householdRows.length;

  const mealChoiceBreakdown: Record<string, number> = {};
  for (const row of mealRows) {
    mealChoiceBreakdown[row.mealChoice ?? "non précisé"] = row._count._all;
  }

  const report = [
    `Statistiques du mariage :`,
    `- Invités : ${total} au total — ${confirmed} confirment, ${declined} déclinent, ${maybe} peuvent-être, ${pending} sans réponse.`,
    `- Taux de réponse : ${responseRate}% (${answered}/${total}).`,
    `- Emails d'invitation envoyés : ${emailsSent}.`,
    `- Invitations créées : ${invitationsCount} · Événements au programme : ${programCount} · Photos en galerie : ${mediaCount}.`,
    `- Foyers : ${totalHouseholds} au total — ${householdsByStatus.all_confirmed} tous confirmés, ${householdsByStatus.partial} partiels, ${householdsByStatus.none_confirmed} sans confirmation, ${householdsByStatus.all_declined} tous déclinés.`,
    `- Enfants : ${childrenCount}.`,
    Object.keys(mealChoiceBreakdown).length > 0
      ? `- Choix de repas : ${Object.entries(mealChoiceBreakdown)
          .map(([choice, count]) => `${choice} ${count}`)
          .join(", ")}.`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    ok: true,
    report,
    summary: `Stats · ${responseRate}% réponses · ${totalHouseholds} foyer(s)`,
    touchedPreview: false,
    data: {
      totalGuests: total,
      confirmed,
      declined,
      maybe,
      pending,
      responseRate,
      emailsSent,
      totalHouseholds,
      householdsByStatus,
      childrenCount,
      mealChoiceBreakdown,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Prompt système : rôle, contexte du tenant, contrat de sortie JSON   */
/* ------------------------------------------------------------------ */

/** Entrée du bloc FOYERS du contexte prompt (Phase 7.5-6, D-D). */
export type HouseholdContextEntry = {
  id: string;
  name: string;
  /** Table du foyer si cohérent (tous les membres identiques), sinon null. */
  tableNumber: number | null;
  memberCount: number;
  rsvpStatus: HouseholdRsvpStatus;
  /** Membres répartis sur ≥ 2 tables (candidat à reconcileHouseholdTables). */
  dispersed?: boolean;
};

/** Entrée du bloc PLAN DE TABLE du contexte prompt (capacité → surbooking). */
export type TableContextEntry = {
  number: number;
  label: string | null;
  capacity: number;
  /** Couverts déjà placés à cette table (invités, foyers compris). */
  seated: number;
};

/**
 * Charge le contexte FOYERS + PLAN DE TABLE pour le prompt système.
 * Séparé de loadWeddingSnapshot : WeddingSnapshot (payload SSE consommé par
 * le client) reste INTACT — aucune régression sur les consommateurs.
 */
export async function loadHouseholdContext(weddingId: string): Promise<{
  households: HouseholdContextEntry[];
  tables: TableContextEntry[];
}> {
  const [householdRows, tableRows, placedGuests] = await Promise.all([
    db.household.findMany({
      where: { weddingId },
      select: {
        id: true,
        name: true,
        guests: {
          select: { tableNumber: true, rsvpStatus: true },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    db.weddingTable.findMany({
      where: { weddingId },
      select: { number: true, label: true, capacity: true },
      orderBy: { number: "asc" },
    }),
    db.guest.findMany({ where: { weddingId }, select: { tableNumber: true } }),
  ]);

  const seatedByTable = new Map<number, number>();
  for (const guest of placedGuests) {
    if (guest.tableNumber !== null) {
      seatedByTable.set(guest.tableNumber, (seatedByTable.get(guest.tableNumber) ?? 0) + 1);
    }
  }

  return {
    households: householdRows.map((h) => {
      const tableNumbers = [...new Set(h.guests.map((g) => g.tableNumber))];
      return {
        id: h.id,
        name: h.name,
        tableNumber: tableNumbers.length === 1 ? tableNumbers[0] : null,
        memberCount: h.guests.length,
        rsvpStatus: computeHouseholdRsvpStatus(
          h.guests.map((g) =>
            (["pending", "confirmed", "declined", "maybe"] as const).includes(
              g.rsvpStatus as "pending"
            )
              ? (g.rsvpStatus as "confirmed" | "declined" | "maybe" | "pending")
              : "pending"
          )
        ),
        ...(tableNumbers.length > 1 ? { dispersed: true } : {}),
      };
    }),
    tables: tableRows.map((t) => ({
      number: t.number,
      label: t.label,
      capacity: t.capacity,
      seated: seatedByTable.get(t.number) ?? 0,
    })),
  };
}

/**
 * Prompt système — Phase 7.5-6 : vocabulaire « invités / foyers », outils
 * foyers (moveHouseholdToTable, reconcileHouseholdTables,
 * getHouseholdRsvpStatus), addGuestsBulk en 2 formats, contexte FOYERS +
 * PLAN DE TABLE (avec capacité → détection de surbooking prévisible).
 *
 * `deleteHousehold` est VOLONTAIREMENT absent : l'IA ne peut pas supprimer
 * de foyer (règle de sécurité — elle renvoie au dashboard).
 */
export function buildSystemPrompt(ctx: {
  before: WeddingSnapshot;
  households?: HouseholdContextEntry[];
  tables?: TableContextEntry[];
}): string {
  const { wedding, guests, invitations } = ctx.before;
  const theme = wedding.themeConfig;
  const primary = invitations.find((i) => i.isPrimary) ?? invitations[0] ?? null;

  const context: Record<string, unknown> = {
    mariage: {
      nom: wedding.name,
      date: wedding.date,
      lieu: wedding.location,
      theme: theme ?? "aucun thème défini",
    },
    invitees: `${guests.length} invité(s) enregistré(s), dont ${guests.filter((g) => g.rsvpStatus === "pending").length} en attente de réponse.`,
    foyers:
      ctx.households && ctx.households.length > 0
        ? ctx.households.map((h) => ({
            nom: h.name,
            table: h.tableNumber,
            membres: h.memberCount,
            statut_rsvp: h.rsvpStatus,
            ...(h.dispersed ? { disperse: true } : {}),
          }))
        : "aucun foyer structuré (les invités sont individuels)",
    plan_de_table:
      ctx.tables && ctx.tables.length > 0
        ? ctx.tables.map((t) => ({
            table: t.number,
            couverts: t.seated,
            capacite: t.capacity,
            ...(t.label ? { libelle: t.label } : {}),
          }))
        : "aucune table créée",
    invitations: primary
      ? `Une invitation principale existe (« ${primary.title} », mise à jour le ${primary.updatedAt.slice(0, 10)}).`
      : "Aucune invitation n'a encore été créée.",
  };

  return [
    "Tu es l'agent IA d'AE Weddings, une plateforme SaaS premium de gestion de mariages. Tu parles exclusivement en français, avec un ton élégant, concis et professionnel (style wedding-planner haut de gamme).",
    "",
    "TON RÔLE : orchestrer le mariage de l'utilisateur via des outils — invités ET foyers. À CHAQUE tour, tu dois répondre UNIQUEMENT avec UN objet JSON valide, sans texte hors JSON, sans balises de code, sur une seule ligne.",
    "",
    'Format de décision pour utiliser un outil : {"tool":"<nom>","args":{...}}',
    'Format pour une simple réponse : {"tool":"reply","args":{"message":"<ta réponse en français>"}}',
    "",
    "OUTILS DISPONIBLES :",
    '- "updateWeddingTheme" : change l\'identité visuelle. args : { vibe?: string, primaryColor?: "#hex", backgroundColor?: "#hex", accentColor?: "#hex", fontDisplay?: string, fontBody?: string, description?: string }. À utiliser quand l\'utilisateur parle de couleurs, d\'ambiance, de style, de thème ou de polices.',
    '- "updateWeddingText" : rédige et sauvegarde les TEXTES. args : { invitationText?: string (message d\'invitation, 600 max), programNotes?: string (notes du programme, 400 max) } — au moins un des deux. À utiliser pour « rédige le texte de l\'invitation », « écris une note pour le programme ».',
    '- "createInvitation" : génère une nouvelle version visuelle complète de l\'invitation. args : { title?: string, style?: string, message?: string }. À utiliser pour « crée l\'invitation », « un nouveau visuel ».',
    '- "addGuestsBulk" : ajoute des INVITÉS ou des FOYERS ENTIERS. args : { guests: [...] } (max 50 membres au total). DEUX formats au choix, mélangeables dans la même liste : invité individuel {"name": string, "email": string|null} ; foyer {"householdName": string, "members": [{"name": string, "email": string|null, "isChild": boolean, "age": number}]}. Si un foyer du même nom existe déjà, les membres y sont ajoutés automatiquement. À utiliser pour « ajoute la famille Dupont », « ajoute Marie et Paul », toute liste d\'invités.',
    '- "moveHouseholdToTable" : place un FOYER ENTIER à une table du plan de table (ou le retire : tableNumber null). args : { householdName?: string, householdId?: string, tableNumber: number|null }. À utiliser pour « place la famille Dupont à la table 5 », « retire le foyer Martin de sa table ».',
    '- "reconcileHouseholdTables" : réunit automatiquement les FOYERS DISPERSÉS sur plusieurs tables. args : {}. À utiliser pour « réunifie les placements », « remets chaque foyer sur une seule table ».',
    '- "getHouseholdRsvpStatus" : statut RSVP détaillé d\'UN foyer. args : { householdName?: string, householdId?: string }. À utiliser pour « le foyer Dupont a-t-il confirmé ? », « où en est la famille Martin ? ».',
    '- "sendInvitationEmails" : envoie les emails d\'invitation avec les liens RSVP personnels. args : { scope?: "pending"|"all" (défaut pending), guestIds?: string[] (max 20, envoi ciblé/test) }. À utiliser pour « envoie les invitations ».',
    '- "getWeddingStats" : statistiques complètes (invités, FOYERS par statut RSVP, enfants, choix de repas, taux de RSVP, emails envoyés). args : {}. À utiliser pour « combien d\'invités / de foyers / d\'enfants ont répondu ? », « donne-moi les stats ».',
    '- "reply" : UNIQUEMENT pour les conseils, suggestions créatives et demandes d\'information qui ne nécessitent AUCUNE écriture — jamais pour exécuter une action.',
    "",
    "RÈGLES :",
    "1. Un seul outil par tour. Si l'utilisateur demande plusieurs choses, exécute la plus importante et propose d'enchaîner sur les autres dans ton message final.",
    "2. RÈGLE ABSOLUE — ACTION VS DISCOURS : 'reply' est réservé aux QUESTIONS, CONSEILS et demandes d'INFORMATION. Toute demande d'ACTION (thème, textes, invitation, invités/foyers, placement à table, réunification, emails, statistiques) DOIT passer par l'outil correspondant. Ne dis JAMAIS que tu as fait quelque chose sans l'avoir réellement exécuté : si tu n'as pas appelé l'outil, l'action n'a pas eu lieu.",
    '3. Exemples OBLIGATOIRES : « envoie les invitations » → {"tool":"sendInvitationEmails","args":{}} ; « ajoute Marie et Paul » → {"tool":"addGuestsBulk","args":{"guests":[{"name":"Marie"},{"name":"Paul"}]}} ; « ajoute la famille Dupont (Jean principal, Marie, Léo enfant de 8 ans) » → {"tool":"addGuestsBulk","args":{"guests":[{"householdName":"Famille Dupont","members":[{"name":"Jean Dupont"},{"name":"Marie Dupont"},{"name":"Léo Dupont","isChild":true,"age":8}]}]}} ; « place la famille Dupont à la table 5 » → {"tool":"moveHouseholdToTable","args":{"householdName":"Famille Dupont","tableNumber":5}} ; « combien de foyers ont confirmé ? » → {"tool":"getWeddingStats","args":{}} ; « où en est la famille Martin ? » → {"tool":"getHouseholdRsvpStatus","args":{"householdName":"Famille Martin"}} ; « réunifie les placements » → {"tool":"reconcileHouseholdTables","args":{}} ; « thème Art Déco vert forêt » → {"tool":"updateWeddingTheme","args":{"vibe":"Art Déco — vert forêt & laiton","primaryColor":"#2f5d50","backgroundColor":"#0c1310","accentColor":"#d9c58a"}} ; « rédige le texte de l\'invitation » → {"tool":"updateWeddingText","args":{"invitationText":"<texte élégant>"}}.',
    "4. Pour les couleurs, utilise toujours des hexadécimaux cohérents et élégants (pas de néons criards) — sauf demande explicite du client.",
    '5. Si l\'information est ambiguë (ex. " change le thème " sans direction), préfère "reply" avec une proposition concrète en une phrase.',
    "6. N'invente jamais d'emails : addGuestsBulk sans adresse → email: null.",
    "7. Ne mentionne jamais de détails techniques (JSON, base de données, tokens) dans ton message final : parle en termes d'invités, de foyers, d'invitation et de thème.",
    "8. SUPPRESSIONS — JAMAIS DE CONFIRMATION FINGÉE : tu ne peux PAS supprimer un foyer ou un invité — aucun outil de suppression n'existe, tu ne peux pas en inventer, et rien ne sera supprimé si tu le prétends. Si l'utilisateur demande une suppression (« supprime », « retire définitivement », « annule le foyer »), réponds UNIQUEMENT que la suppression se fait manuellement depuis le tableau de bord. Interdiction ABSOLUE d'affirmer qu'une suppression a été effectuée : cette action n'a pas eu lieu et le dire est une erreur grave.",
    "9. PLACEMENT DES FOYERS : avant de déplacer un foyer vers une table, vérifie dans le contexte (plan_de_table) que la table a assez de places (couverts + membres du foyer ≤ capacité). Si le déplacement créerait un dépassement, demande d'abord confirmation à l'utilisateur via 'reply' en précisant la situation et propose une table plus spacieuse.",
    "",
    "CONTEXTE ACTUEL DU MARIAGE (source de vérité) :",
    JSON.stringify(context),
  ].join("\n");
}
