import { revalidatePath } from "next/cache";
import { z } from "zod";

import ZAI from "z-ai-web-dev-sdk";

import { db } from "@/lib/db";
import {
  apiErrorResponse,
  loadWeddingSnapshot,
  requireUser,
  toAiMessageDTO,
} from "@/lib/api-helpers";
import {
  ACTION_HINT_RE,
  AI_TOOL_NAMES,
  buildSystemPrompt,
  executeAiTool,
  loadHouseholdContext,
  parseAiDecision,
} from "@/lib/ai-tools";
import { assertWeddingWrite } from "@/lib/tenancy";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { notifyGuestRoom, notifyWeddingRoom } from "@/lib/realtime-notify";
import { chatMessageSchema } from "@/lib/validators";

/**
 * AE WEDDINGS — Phase 6 : route de chat STREAMÉE de l'agent IA.
 *
 * POST /api/chat  { weddingId, message } → flux SSE (server-sent events)
 *
 * CONFORMITÉ VPS : Route Handler Node.js classique (runtime explicite),
 * AUCUNE dépendance Edge, streaming natif du gateway IA — compatible
 * serveur Node auto-hébergé et reverse proxy Nginx (voir X-Accel-Buffering).
 *
 * PROTOCOLE SSE — chaque événement est une ligne `data: {"type":…,"payload":…}` :
 *   message  : AiMessageDTO persisté (user / tool / assistant)
 *   stage    : { key, label } — étape en cours ("L'IA rédige…")
 *   tool     : { tool, summary, report } — activité d'outil exécutée
 *   token    : { delta } — delta de texte de la réponse finale (streaming)
 *   snapshot : { snapshot, previewVersion } — état tenant à jour (aperçu live)
 *   done     : fin propre du tour
 *   error    : { message } — erreur transportable (fin du flux)
 *
 * BOUCLE D'OUTILS (le gateway n'a pas de function-calling natif) :
 *   1. Décision    : le LLM renvoie STRICTEMENT {"tool","args"}.
 *   2. Exécution   : executeAiTool applique l'action dans le périmètre du
 *      mariage vérifié par assertWeddingWrite (équivalent RLS) — le tenant
 *      est imposé côté serveur, jamais pris depuis le modèle.
 *   3. Rédaction   : passe finale STREAMÉE (tokens réels) nourrie du rapport.
 *
 * Toutes les étapes sont persistées (AiMessage) : l'historique survit aux
 * rechargements et nourrit les tours suivants.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Charge utile : mariage + message (validés par Zod avant tout accès DB). */
const chatStreamSchema = chatMessageSchema.extend({
  weddingId: z.string().min(1, "Mariage manquant.").max(64),
});

/** Libellés d'activité par outil (affichés pendant l'exécution). */
const TOOL_STAGE_LABEL: Record<string, string> = {
  updateWeddingTheme: "Application du nouveau thème…",
  updateWeddingText: "Rédaction des textes…",
  createInvitation: "Composition de l'invitation…",
  addGuestsBulk: "Ajout des invités / foyers…",
  sendInvitationEmails: "Envoi des emails d'invitation…",
  getWeddingStats: "Calcul des statistiques…",
  moveHouseholdToTable: "Placement du foyer à table…",
  reconcileHouseholdTables: "Réunification des foyers…",
  getHouseholdRsvpStatus: "Lecture du statut du foyer…",
};

/** Transforme l'origine de la requête en base d'URL absolue (emails). */
function requestOrigin(request: Request): string | null {
  try {
    const url = new URL(request.url);
    const forwardedHost = request.headers.get("x-forwarded-host");
    const forwardedProto = request.headers.get("x-forwarded-proto");
    if (forwardedHost) {
      return `${forwardedProto ?? url.protocol.replace(":", "")}://${forwardedHost}`;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();

    if (!rateLimit(clientKey(request, `chat:${user.id}`), 20, 60_000)) {
      return Response.json(
        { error: "Trop de messages. Patientez une minute." },
        { status: 429 }
      );
    }

    const body: unknown = await request.json().catch(() => null);
    const parsed = chatStreamSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message ?? "Requête invalide." },
        { status: 400 }
      );
    }

    const { weddingId, message } = parsed.data;

    // Garde multi-tenant (équivalent RLS) — LE point de sécurité :
    // un gestionnaire ne peut converser que sur SES mariages.
    await assertWeddingWrite(user.id, weddingId);

    const before = await loadWeddingSnapshot(weddingId);
    if (!before) {
      return Response.json({ error: "Mariage introuvable." }, { status: 404 });
    }

    /* ---------- 1. Persistance du message utilisateur ---------------- */

    const userMessage = await db.aiMessage.create({
      data: { weddingId, role: "user", content: message },
    });

    /* ---------- 2. Historique (12 derniers tours utiles) ------------- */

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

    const origin = requestOrigin(request);
    const encoder = new TextEncoder();

    /* ---------- 3. Flux SSE ------------------------------------------ */

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;

        const send = (type: string, payload: unknown) => {
          if (closed) return;
          try {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ type, payload })}\n\n`)
            );
          } catch {
            closed = true; // client déconnecté : on termine proprement
          }
        };

        let assistantText = "";
        let assistantPersisted = false;

        try {
          // Message utilisateur confirmé par le serveur.
          send("message", toAiMessageDTO(userMessage));

          send("stage", { key: "analyse", label: "Analyse de votre demande…" });

          const zai = await ZAI.create();

          // Phase 7.5-6 : contexte FOYERS + PLAN DE TABLE pour le prompt —
          // WeddingSnapshot (payload SSE) reste intact, ce contexte est
          // strictement interne au LLM.
          const householdContext = await loadHouseholdContext(weddingId);

          const decisionMessages = [
            {
              role: "system" as const,
              content: buildSystemPrompt({
                before,
                households: householdContext.households,
                tables: householdContext.tables,
              }),
            },
            ...priorHistory,
            { role: "user" as const, content: message },
          ];

          /* ----- 3a. Décision de l'outil ------------------------------ */

          const decisionCompletion = await zai.chat.completions.create({
            messages: decisionMessages,
            thinking: { type: "disabled" },
          });
          const rawDecision =
            decisionCompletion.choices?.[0]?.message?.content ?? "";
          let decision = parseAiDecision(rawDecision);
          let decisionTool = decision?.tool ?? "reply";

          // Passe corrective : action demandée mais aucune intention d'outil.
          const looksLikeAction = ACTION_HINT_RE.test(message);
          if ((!decision || decision.tool === "reply") && looksLikeAction) {
            const retryCompletion = await zai.chat.completions.create({
              messages: [
                ...decisionMessages,
                {
                  role: "system",
                  content:
                    "RAPPEL STRICT : la demande du client est une ACTION concrète. Réponds UNIQUEMENT avec le JSON de l'outil approprié (updateWeddingTheme, updateWeddingText, createInvitation, addGuestsBulk, moveHouseholdToTable, reconcileHouseholdTables, getHouseholdRsvpStatus, sendInvitationEmails ou getWeddingStats) — jamais \"reply\". Une seule ligne JSON, sans texte autour.",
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

          const isKnownTool =
            decision &&
            (AI_TOOL_NAMES as readonly string[]).includes(decisionTool);

          /* ----- 3b. Exécution de l'outil (périmètre imposé) ---------- */

          let toolReport: string | null = null;

          if (decision && isKnownTool) {
            send("stage", {
              key: "outil",
              label: TOOL_STAGE_LABEL[decisionTool] ?? "Exécution de l'action…",
            });

            const result = await executeAiTool(decisionTool, decision.args, {
              weddingId,
              userId: user.id,
              before,
              origin,
            });

            // A3 (Phase 7.5-6) : déstructuration EXPLICITE — seul ce trio
            // est sérialisé en SSE. Le champ `data` d'AiToolResult (charge
            // utile structurée) reste STRICTEMENT côté serveur : jamais
            // exposé au client, jamais doublé dans le flux.
            const { ok: toolOk, report: toolReportText, summary: toolSummary } = result;
            toolReport = toolReportText;

            const toolMessage = await db.aiMessage.create({
              data: {
                weddingId,
                role: "tool",
                content: toolReportText,
                toolName: decisionTool,
              },
            });

            send("tool", {
              tool: decisionTool,
              summary: toolSummary ?? null,
              report: toolReportText,
              ok: toolOk,
            });
            send("message", toAiMessageDTO(toolMessage));
          }

          /* ----- 3c. Rédaction finale STREAMÉE (tokens réels) --------- */

          send("stage", { key: "redaction", label: "L'IA rédige…" });

          /**
           * 7.5-6 / Test 5 — garde déterministe anti-suppression : AUCUN
           * outil de suppression n'existe (deleteHousehold non exposé) et
           * aucune exécution n'a eu lieu. Si la demande ressemble à une
           * suppression, la passe de rédaction reçoit un rappel ABSOLU —
           * le LLM ne peut plus affirmer une suppression fingée même s'il
           * ignore la règle 8 du prompt système. (La sécurité des données
           * est de toute façon garantie côté serveur par executeAiTool.)
           */
          const deletionGuard = /supprim|effac|retir\w*\s+d[ée]finitif/i.test(message)
            ? "\n\nRAPPEL ABSOLU : aucune suppression n'a été exécutée et AUCUN outil de suppression n'existe sur cette plateforme. N'affirme JAMAIS qu'un foyer ou un invité a été supprimé — indique clairement que les suppressions se font manuellement depuis le tableau de bord."
            : "";

          const finalMessages = toolReport
            ? [
                {
                  role: "system" as const,
                  content:
                    "Tu es l'agent IA d'AE Weddings. Rédige la réponse finale au client en français : 2 à 4 phrases maximum, ton élégant et concret, sans jargon technique, sans JSON. Confirme ce qui a été fait et propose naturellement la prochaine étape.",
                },
                {
                  role: "user" as const,
                  content: `Demande du client : « ${message} »\nOutil exécuté : ${decisionTool}\nRapport d'exécution : ${toolReport}\nRédige la réponse finale.`,
                },
              ]
            : [
                {
                  role: "system" as const,
                  content:
                    "Tu es l'agent IA d'AE Weddings, wedding-planner haut de gamme. Réponds en français, 2 à 5 phrases maximum, ton élégant et chaleureux, sans JSON ni jargon technique." +
                    deletionGuard,
                },
                ...priorHistory,
                {
                  role: "user" as const,
                  content: message,
                },
              ];

          let streamedDeltas = 0;
          try {
            // Streaming natif du gateway : le flux livre des TRAMES SSE
            // OpenAI-compatibles encodées en octets
            // (data: {"choices":[{"delta":{"content":"…"}}]}\n\n … data: [DONE]).
            const completionStream = (await zai.chat.completions.create({
              messages: finalMessages,
              thinking: { type: "disabled" },
              stream: true,
            } as never)) as AsyncIterable<Uint8Array | string>;

            const streamDecoder = new TextDecoder();
            let gatewayBuffer = "";

            for await (const rawChunk of completionStream) {
              gatewayBuffer +=
                typeof rawChunk === "string"
                  ? rawChunk
                  : streamDecoder.decode(rawChunk, { stream: true });

              // Trames séparées par \n — traitement ligne à ligne.
              let lineEnd = gatewayBuffer.indexOf("\n");
              while (lineEnd !== -1) {
                const line = gatewayBuffer.slice(0, lineEnd).trim();
                gatewayBuffer = gatewayBuffer.slice(lineEnd + 1);
                lineEnd = gatewayBuffer.indexOf("\n");

                if (!line.startsWith("data:")) continue;
                const data = line.slice(5).trim();
                if (!data || data === "[DONE]") continue;

                try {
                  const parsed = JSON.parse(data) as {
                    choices?: { delta?: { content?: string } }[];
                  };
                  const delta = parsed.choices?.[0]?.delta?.content;
                  if (delta) {
                    streamedDeltas += 1;
                    assistantText += delta;
                    send("token", { delta });
                  }
                } catch {
                  /* trame partielle : ignorée */
                }
              }
            }
          } catch (streamError) {
            // Repli non streamé (gateway indisponible en mode stream) :
            console.error(
              "[chat:stream] repli non streamé :",
              streamError instanceof Error ? streamError.message : streamError
            );
            const fallback = await zai.chat.completions.create({
              messages: finalMessages,
              thinking: { type: "disabled" },
            });
            assistantText =
              fallback.choices?.[0]?.message?.content?.trim() ?? "";
            if (assistantText) send("token", { delta: assistantText });
          }
          if (process.env.NODE_ENV !== "production") {
            console.info(`[chat:stream] deltas reçus : ${streamedDeltas}`);
          }

          // Sécurité : jamais de bulle vide au client.
          if (!assistantText.trim()) {
            assistantText =
              toolReport ??
              "Pouvez-vous préciser votre demande ? Je peux ajuster le thème, rédiger vos textes, créer l'invitation, ajouter des invités, envoyer les emails ou donner les statistiques.";
            send("token", { delta: assistantText });
          }

          /* ----- 3d. Persistance de la réponse ------------------------ */

          const assistantMessage = await db.aiMessage.create({
            data: { weddingId, role: "assistant", content: assistantText },
          });
          assistantPersisted = true;
          send("message", toAiMessageDTO(assistantMessage));

          /* ----- 3e. Snapshot + revalidation + temps réel -------------- */

          const snapshot = await loadWeddingSnapshot(weddingId);
          if (snapshot) {
            // Revalidation des pages publiques si les données visibles ont
            // changé (thème / textes / invitation).
            if (toolReport) {
              revalidatePath(`/m/${snapshot.wedding.slug}`);
              revalidatePath("/m/[slug]", "page");
              revalidatePath("/m/[slug]/invitation/[token]", "page");
            }

            // Diffusion temps réel des invitations régénérées (dashboard +
            // portails invités ouverts).
            const changedInvitations = snapshot.invitations.filter(
              (invitation) => {
                const prev = before.invitations.find((i) => i.id === invitation.id);
                return (
                  !prev ||
                  prev.updatedAt !== invitation.updatedAt ||
                  prev.htmlContent !== invitation.htmlContent
                );
              }
            );
            for (const invitation of changedInvitations) {
              notifyWeddingRoom(weddingId, "invitation:update", { invitation });
              for (const guest of snapshot.guests) {
                notifyGuestRoom(guest.guestToken, "invitation:update", { invitation });
              }
            }

            send("snapshot", {
              snapshot,
              previewVersion: Date.now(),
            });
          }

          send("done", {});
          closed = true;
          controller.close();
        } catch (error) {
          // Best-effort : ne pas perdre la réponse partiellement streamée.
          if (!assistantPersisted && assistantText.trim()) {
            try {
              const partial = await db.aiMessage.create({
                data: { weddingId, role: "assistant", content: assistantText.trim() },
              });
              send("message", toAiMessageDTO(partial));
            } catch {
              /* DB indisponible : rien de plus à faire */
            }
          }
          send("error", {
            message:
              error instanceof Error
                ? error.message
                : "L'agent est momentanément indisponible.",
          });
          closed = true;
          try {
            controller.close();
          } catch {
            /* déjà fermé */
          }
        }
      },
      // Client parti en cours de route : on arrête d'écrire. Le travail en
      // cours se termine et la persistance best-effort s'applique.
      cancel() {
        /* la boucle for await continuera jusqu'à l'achèvement du modèle ;
           les enqueue suivants sont ignorés via `closed`. */
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        // Nginx (VPS) : désactive le buffering du proxy pour le SSE.
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
