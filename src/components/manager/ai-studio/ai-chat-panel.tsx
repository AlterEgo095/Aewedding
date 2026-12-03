"use client";

import * as React from "react";
import {
  BarChart3,
  Mail,
  Palette,
  PenLine,
  SendHorizonal,
  Sparkles,
  Square,
  UserPlus,
  Wand2,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { AiMessageDTO, AiStage } from "@/lib/types";
import { AeButton } from "@/components/ae/ae-button";
import { AeTextarea } from "@/components/ae/ae-input";

/**
 * AE WEDDINGS — Colonne conversation du Studio IA (Phase 6)
 *
 * Glassmorphism Or & Noir : bulles translucides floutées, messages IA
 * soulignés d'une icône dorée, messages utilisateur sobres alignés à
 * droite. Affiche en direct :
 *   - l'étape en cours (stage : « L'IA rédige… »),
 *   - le texte streamé avec curseur clignotant,
 *   - les chips d'activité des outils exécutés côté serveur.
 */

const TOOL_META: Record<
  string,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  updateWeddingTheme: { label: "Thème mis à jour", icon: Palette },
  updateWeddingText: { label: "Textes mis à jour", icon: PenLine },
  createInvitation: { label: "Invitation créée", icon: Wand2 },
  addGuestsBulk: { label: "Invités ajoutés", icon: UserPlus },
  sendInvitationEmails: { label: "Emails d'invitation", icon: Mail },
  getWeddingStats: { label: "Statistiques", icon: BarChart3 },
};

const SUGGESTIONS = [
  "Passe le thème en Art Déco, vert forêt et laiton",
  "Rédige le texte de l'invitation",
  "Ajoute 4 invités de démonstration avec leurs emails",
  "Envoie les invitations aux invités en attente",
  "Combien d'invités ont répondu ?",
];

/* ------------------------------------------------------------------ */
/* Bulles                                                              */
/* ------------------------------------------------------------------ */

function ToolChip({ message }: { message: AiMessageDTO }) {
  const meta = TOOL_META[message.toolName ?? ""];
  if (!meta) return null;
  const Icon = meta.icon;
  return (
    <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-gold/25 bg-gold/10 px-3 py-1.5 text-[11px] font-medium tracking-wide text-gold-light">
      <Icon aria-hidden className="size-3.5" />
      {meta.label}
    </div>
  );
}

function AssistantBubble({ content, streaming }: { content: string; streaming?: boolean }) {
  return (
    <div className="flex max-w-full items-end gap-2.5">
      <span
        aria-hidden
        className="gold-ring mb-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border border-gold/40 bg-gold/10"
      >
        <Sparkles className="size-4 text-gold-light" />
      </span>
      <div
        className={cn(
          "glass-bubble max-w-[calc(100%-2.75rem)] rounded-2xl rounded-bl-md border border-gold/20 bg-white/[0.05] px-4 py-3 backdrop-blur-xl",
          streaming && "border-gold/35"
        )}
      >
        <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-cream/90">
          {content}
          {streaming ? (
            <span
              aria-hidden
              className="ml-1 inline-block h-[1.05em] w-[2px] translate-y-[2px] animate-pulse rounded-full bg-gold-light"
            />
          ) : null}
        </p>
      </div>
    </div>
  );
}

function UserBubble({ content }: { content: string }) {
  return (
    <div className="flex max-w-full justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-br-md border border-white/10 bg-black/40 px-4 py-3 backdrop-blur-sm">
        <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-cream/80">
          {content}
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Panneau                                                             */
/* ------------------------------------------------------------------ */

export function AiChatPanel({
  weddingName,
  messages,
  stage,
  partialText,
  isStreaming,
  onSend,
  onStop,
  className,
}: {
  weddingName: string;
  messages: AiMessageDTO[];
  stage: AiStage | null;
  partialText: string;
  isStreaming: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
  className?: string;
}) {
  const [draft, setDraft] = React.useState("");
  const messagesRef = React.useRef<HTMLDivElement | null>(null);

  function submit() {
    const trimmed = draft.trim();
    if (!trimmed || isStreaming) return;
    onSend(trimmed);
    setDraft("");
  }

  // Auto-scroll doux vers le bas (messages + streaming).
  React.useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, partialText, stage, isStreaming]);

  const isEmpty = messages.length === 0 && !isStreaming;

  return (
    <section
      aria-label="Conversation avec l'agent IA"
      className={cn(
        "flex min-h-0 flex-col overflow-hidden rounded-2xl border border-gold/20 bg-surface/50 backdrop-blur-xl",
        className
      )}
    >
      {/* En-tête */}
      <header className="flex items-center gap-3 border-b border-gold/15 px-5 py-4">
        <span
          aria-hidden
          className="flex size-10 items-center justify-center rounded-xl border border-gold/40 bg-gold/10 text-gold-light"
        >
          <Sparkles className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-[15px] font-semibold text-cream">
            Agent IA · {weddingName}
          </h2>
          <p className="text-[11px] text-muted-foreground">
            {isStreaming
              ? (stage?.label ?? "L'IA rédige…")
              : "Thème, textes, invitation, invités, emails, statistiques"}
          </p>
        </div>
        {/* Indicateur d'activité */}
        <span
          aria-hidden
          className={cn(
            "flex items-center gap-1 rounded-full border border-gold/20 px-2.5 py-1 text-[10px] uppercase tracking-[0.18em]",
            isStreaming
              ? "animate-pulse border-gold/40 bg-gold/10 text-gold-light"
              : "text-muted-foreground/70"
          )}
        >
          {isStreaming ? "En cours" : "Prêt"}
        </span>
      </header>

      {/* Flux de messages */}
      <div
        ref={messagesRef}
        className="scrollbar-thin min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-5"
      >
        {isEmpty ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <span
              aria-hidden
              className="gold-ring flex size-14 items-center justify-center rounded-full border border-gold/40 bg-gold/10"
            >
              <Sparkles className="size-6 text-gold-light" />
            </span>
            <p className="mt-4 font-display text-lg font-semibold text-cream">
              Déléguez l&apos;orchestration à votre agent
            </p>
            <p className="mt-2 max-w-[38ch] text-[13px] leading-relaxed text-muted-foreground">
              Thème, textes d&apos;invitation, liste d&apos;invités, campagne
              d&apos;emails ou statistiques : décrivez simplement ce qu&apos;il
              faut faire — c&apos;est exécuté et appliqué en direct.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => onSend(suggestion)}
                  className="rounded-full border border-gold/25 bg-gold/5 px-3.5 py-1.5 text-[11.5px] text-cream/75 outline-none transition-colors hover:border-gold/50 hover:bg-gold/15 hover:text-gold-light focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((message) =>
              message.role === "user" ? (
                <div key={message.id} className="flex flex-col items-end">
                  <UserBubble content={message.content} />
                </div>
              ) : message.role === "tool" ? (
                <div key={message.id} className="flex flex-col items-start">
                  <ToolChip message={message} />
                  <p className="ml-11 max-w-[85%] text-[11.5px] leading-relaxed text-muted-foreground">
                    {message.content}
                  </p>
                </div>
              ) : (
                <div key={message.id}>
                  <AssistantBubble content={message.content} />
                </div>
              )
            )}

            {/* Bulle en cours de streaming (curseur clignotant) */}
            {isStreaming && partialText ? (
              <AssistantBubble content={partialText} streaming />
            ) : null}

            {/* Indicateur d'étape (avant les premiers tokens) */}
            {isStreaming && !partialText ? (
              <div className="flex items-end gap-2.5">
                <span
                  aria-hidden
                  className="gold-ring mb-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border border-gold/40 bg-gold/10"
                >
                  <Sparkles className="size-4 animate-pulse text-gold-light" />
                </span>
                <div className="rounded-2xl rounded-bl-md border border-gold/20 bg-white/[0.05] px-4 py-3 backdrop-blur-xl">
                  <p className="flex items-center gap-2 text-[13px] text-gold-light">
                    {stage?.label ?? "L'IA rédige…"}
                    <span className="flex gap-1" aria-hidden>
                      <span className="size-1.5 animate-bounce rounded-full bg-gold/70 [animation-delay:0ms]" />
                      <span className="size-1.5 animate-bounce rounded-full bg-gold/70 [animation-delay:150ms]" />
                      <span className="size-1.5 animate-bounce rounded-full bg-gold/70 [animation-delay:300ms]" />
                    </span>
                  </p>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* Composeur */}
      <footer className="border-t border-gold/15 px-4 py-3.5">
        <div className="flex items-end gap-2">
          <AeTextarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submit();
              }
            }}
            placeholder="Décrivez une action ou posez une question…"
            aria-label="Message pour l'agent IA"
            rows={2}
            className="max-h-32 min-h-[44px] flex-1 resize-none"
            disabled={isStreaming}
          />
          {isStreaming ? (
            <AeButton
              type="button"
              variant="outline"
              size="icon"
              onClick={onStop}
              aria-label="Interrompre la réponse"
              className="size-11 shrink-0"
            >
              <Square aria-hidden className="size-4" />
            </AeButton>
          ) : (
            <AeButton
              type="button"
              onClick={submit}
              disabled={!draft.trim()}
              aria-label="Envoyer le message"
              className="size-11 shrink-0 p-0"
            >
              <SendHorizonal aria-hidden className="size-4" />
            </AeButton>
          )}
        </div>
        <p className="mt-2 text-[10.5px] text-muted-foreground/70">
          Entrée pour envoyer · Maj + Entrée pour un retour à la ligne
        </p>
      </footer>
    </section>
  );
}
