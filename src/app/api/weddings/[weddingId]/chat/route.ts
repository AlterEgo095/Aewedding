import { NextResponse } from "next/server";

import ZAI from "z-ai-web-dev-sdk";

import { db } from "@/lib/db";
import {
  apiErrorResponse,
  requireUser,
  toAiMessageDTO,
  toGuestDTO,
  toInvitationDTO,
  toWeddingDTO,
} from "@/lib/api-helpers";
import {
  AI_TOOL_NAMES,
  buildSystemPrompt,
  executeAiTool,
} from "@/lib/ai-tools";
import { assertWeddingWrite, assertWeddingRead } from "@/lib/tenancy";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { notifyGuestRoom, notifyWeddingRoom } from "@/lib/realtime-notify";
import { chatMessageSchema } from "@/lib/validators";
import type { WeddingSnapshot } from "@/lib/types";

/**
 * POST /api/weddings/[weddingId]/chat — conversation avec l'agent IA.
 * GET  /api/weddings/[weddingId]/chat — historique de conversation.
 *
 * BOUCLE D'OUTILS (le SDK z-ai n'a pas de function-calling natif) :
 *   1. Décision   : le LLM renvoie STRICTEMENT {"tool","args"}.
 *   2. Exécution  : l'outil est appliqué côté serveur, dans le périmètre
 *      d'un mariage vérifié par assertWeddingWrite (équivalent RLS).
 *   3. Reformulation : le LLM rédige la réponse finale à partir du
 *      rapport d'exécution.
 *
 * Toutes les étapes sont persistées (AiMessage : user / tool / assistant)
 * et l'API renvoie les nouveaux messages + un snapshot à jour du tenant,
 * ce qui garantit une interface toujours synchronisée avec la base.
 */

/** Extrait et valide la décision JSON du modèle (tolérante aux fences). */
function parseAiDecision(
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

/**
 * Heuristique anti-hallucination : si le modèle répond sans outil alors
 * que la demande ressemble à une ACTION, on tente une passe corrective.
 * (Défense en profondeur — le prompt système interdit déjà ce cas.)
 */
const ACTION_HINT_RE =
  /\b(envoi\w*|mails?|emails?|ajout\w*|inscri\w*|cr[éeé]\w*|g[éeé]n[èe]r\w*|invitation|th[èe]me|couleur|palette|police)\b/i;

/** Charge le snapshot complet du tenant (utilisé avant et après outils). */
async function loadSnapshot(weddingId: string): Promise<WeddingSnapshot | null> {
  const [wedding, guests, invitations] = await Promise.all([
    db.wedding.findUnique({ where: { id: weddingId } }),
    db.guest.findMany({ where: { weddingId }, orderBy: { createdAt: "asc" } }),
    db.invitation.findMany({ where: { weddingId }, orderBy: { createdAt: "desc" } }),
  ]);
  if (!wedding) return null;
  return {
    wedding: toWeddingDTO(wedding),
    guests: guests.map(toGuestDTO),
    invitations: invitations.map(toInvitationDTO),
  };
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    const { weddingId } = await params;
    const user = await requireUser();
    await assertWeddingRead(user.id, weddingId);

    const messages = await db.aiMessage.findMany({
      where: { weddingId },
      orderBy: { createdAt: "asc" },
      take: 200,
    });
    return NextResponse.json({ messages: messages.map(toAiMessageDTO) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    const { weddingId } = await params;
    const user = await requireUser();

    if (!rateLimit(clientKey(request, `chat:${user.id}`), 20, 60_000)) {
      return NextResponse.json(
        { error: "Trop de messages. Patientez une minute." },
        { status: 429 }
      );
    }

    await assertWeddingWrite(user.id, weddingId);

    const body: unknown = await request.json().catch(() => null);
    const parsed = chatMessageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Message invalide." },
        { status: 400 }
      );
    }

    const before = await loadSnapshot(weddingId);
    if (!before) {
      return NextResponse.json({ error: "Mariage introuvable." }, { status: 404 });
    }

    /* ---------- 1. Persistance du message utilisateur ---------------- */

    const userMessage = await db.aiMessage.create({
      data: { weddingId, role: "user", content: parsed.data.message },
    });

    /* ---------- 2. Décision du modèle -------------------------------- */

    const history = await db.aiMessage.findMany({
      where: { weddingId, role: { in: ["user", "assistant"] } },
      orderBy: { createdAt: "desc" },
      take: 13, // le tout dernier est le message courant
    });
    const priorHistory = history
      .reverse()
      .slice(0, 12)
      .filter((m) => m.id !== userMessage.id)
      .map((m) => ({
        role: m.role === "user" ? ("user" as const) : ("assistant" as const),
        content: m.content,
      }));

    const zai = await ZAI.create();

    const decisionMessages = [
      { role: "system" as const, content: buildSystemPrompt({ before }) },
      ...priorHistory,
      { role: "user" as const, content: parsed.data.message },
    ];

    const decisionCompletion = await zai.chat.completions.create({
      messages: decisionMessages,
      thinking: { type: "disabled" },
    });

    const rawDecision = decisionCompletion.choices?.[0]?.message?.content ?? "";
    let decision = parseAiDecision(rawDecision);
    let decisionTool = decision?.tool ?? "reply";

    // Passe corrective : action demandée mais aucune intention d'outil.
    const looksLikeAction = ACTION_HINT_RE.test(parsed.data.message);
    if ((!decision || decision.tool === "reply") && looksLikeAction) {
      const retryCompletion = await zai.chat.completions.create({
        messages: [
          ...decisionMessages,
          {
            role: "system",
            content:
              "RAPPEL STRICT : la demande du client est une ACTION concrète. Réponds UNIQUEMENT avec le JSON de l'outil approprié (updateWeddingTheme, createInvitation, addGuestsBulk ou sendEmails) — jamais \"reply\". Une seule ligne JSON, sans texte autour.",
          },
        ],
        thinking: { type: "disabled" },
      });
      const retryDecision = parseAiDecision(
        retryCompletion.choices?.[0]?.message?.content ?? ""
      );
      if (
        retryDecision &&
        (AI_TOOL_NAMES as readonly string[]).includes(retryDecision.tool)
      ) {
        decision = retryDecision;
        decisionTool = retryDecision.tool;
      }
    }

    /* ---------- 3. Exécution de l'outil (si décision valide) ---------- */

    let toolMessage: { id: string; role: string; content: string; toolName: string | null; createdAt: Date } | null = null;
    let replyText: string;

    const isKnownTool =
      decision && (AI_TOOL_NAMES as readonly string[]).includes(decisionTool);

    if (decision && isKnownTool) {
      const result = await executeAiTool(decision.tool, decision.args, {
        weddingId,
        userId: user.id,
        before,
      });

      toolMessage = await db.aiMessage.create({
        data: {
          weddingId,
          role: "tool",
          content: result.report,
          toolName: decision.tool,
        },
      });

      /* ---------- 4. Reformulation finale ---------------------------- */

      const finalCompletion = await zai.chat.completions.create({
        messages: [
          {
            role: "system",
            content:
              "Tu es l'agent IA d'AE Weddings. Rédige la réponse finale au client en français : 2 à 4 phrases maximum, ton élégant et concret, sans jargon technique, sans JSON. Confirme ce qui a été fait et propose naturellement la prochaine étape.",
          },
          {
            role: "user",
            content: `Demande du client : « ${parsed.data.message} »\nOutil exécuté : ${decision.tool}\nRapport d'exécution : ${result.report}\nRédige la réponse finale.`,
          },
        ],
        thinking: { type: "disabled" },
      });

      replyText =
        finalCompletion.choices?.[0]?.message?.content?.trim() || result.report;
    } else {
      // Pas d'outil (question / ambigu / JSON illisible) : réponse directe.
      const fallbackReply =
        (decision?.tool === "reply" &&
          typeof decision.args.message === "string" &&
          decision.args.message.trim()) ||
        rawDecision.trim();
      replyText =
        fallbackReply.slice(0, 2000) ||
        "Pouvez-vous préciser votre demande ? Je peux ajuster le thème, créer l'invitation, ajouter des invités ou lancer les emails.";
    }

    const assistantMessage = await db.aiMessage.create({
      data: { weddingId, role: "assistant", content: replyText },
    });

    /* ---------- 5. Snapshot à jour + réponse -------------------------- */

    const snapshot = await loadSnapshot(weddingId);
    if (!snapshot) {
      return NextResponse.json({ error: "Mariage introuvable." }, { status: 404 });
    }

    const newMessages = [
      userMessage,
      ...(toolMessage ? [toolMessage] : []),
      assistantMessage,
    ].map(toAiMessageDTO);

    /* ---------- 6. Temps réel (dashboard + portails invités) ---------- */

    // Si l'IA a créé/modifié une invitation, on la diffuse :
    //   - au dashboard (salon wedding:{id}) pour l'aperçu live ;
    //   - à chaque portail invité (salons personnels guest:{token})
    //     pour le rafraîchissement en direct pendant la consultation.
    // Le HTML d'invitation est une donnée publique du tenant côté invité.
    const changedInvitations = snapshot.invitations.filter((invitation) => {
      const prev = before.invitations.find((i) => i.id === invitation.id);
      return (
        !prev ||
        prev.updatedAt !== invitation.updatedAt ||
        prev.htmlContent !== invitation.htmlContent
      );
    });

    for (const invitation of changedInvitations) {
      notifyWeddingRoom(weddingId, "invitation:update", { invitation });
      for (const guest of snapshot.guests) {
        notifyGuestRoom(guest.guestToken, "invitation:update", { invitation });
      }
    }

    return NextResponse.json({ messages: newMessages, snapshot });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
