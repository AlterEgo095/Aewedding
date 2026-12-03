"use client";

import * as React from "react";
import {
  Mail,
  Palette,
  SendHorizonal,
  Sparkles,
  UserPlus,
  Wand2,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { AiMessageDTO } from "@/lib/types";
import { AeButton } from "@/components/ae/ae-button";
import { AeTextarea } from "@/components/ae/ae-input";

/**
 * AE WEDDINGS — Panneau de l'agent IA
 *
 * Conversation avec l'agent d'orchestration : bulles utilisateur /
 * assistant, puces d'activité pour chaque outil exécuté côté serveur
 * (updateWeddingTheme, createInvitation, addGuestsBulk, sendEmails),
 * suggestions de démarrage et composeur (Entrée = envoyer).
 */

const TOOL_META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  updateWeddingTheme: { label: "Thème mis à jour", icon: Palette },
  createInvitation: { label: "Invitation créée", icon: Wand2 },
  addGuestsBulk: { label: "Invités ajoutés", icon: UserPlus },
  sendEmails: { label: "Emails envoyés", icon: Mail },
};

const SUGGESTIONS = [
  "Change le thème en or rose et ivoire, très romantique",
  "Crée l'invitation principale pour notre mariage",
  "Ajoute 5 invités de test avec leurs emails",
  "Envoie les invitations par email aux invités en attente",
];

export function ChatPanel({
  weddingName,
  messages,
  sending,
  onSend,
  messagesRef,
  className,
}: {
  weddingName: string;
  messages: AiMessageDTO[];
  sending: boolean;
  onSend: (text: string) => void;
  messagesRef: React.RefObject<HTMLDivElement | null>;
  className?: string;
}) {
  const [draft, setDraft] = React.useState("");

  function submit() {
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    onSend(trimmed);
    setDraft("");
  }

  return (
    <section
      aria-label="Agent IA du mariage"
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl border border-gold/20 bg-surface/50 backdrop-blur-xl",
        className
      )}
    >
      {/* En-tête */}
      <header className="flex items-center gap-3 border-b border-gold/15 px-5 py-4">
        <span
          aria-hidden
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold/40 bg-gold/10 text-gold-light"
        >
          <Sparkles className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="font-display text-base font-semibold leading-tight text-cream">
            Agent IA
          </p>
          <p className="truncate text-[11px] text-muted-foreground">
            Orchestration de « {weddingName} »
          </p>
        </div>
        <span
          aria-hidden
          className={cn(
            "ml-auto h-2 w-2 rounded-full transition-opacity",
            sending
              ? "animate-pulse bg-gold"
              : "bg-emerald-400/80"
          )}
        />
      </header>

      {/* Fil de conversation */}
      <div
        ref={messagesRef}
        role="log"
        aria-live="polite"
        aria-label="Historique de conversation"
        className="scrollbar-thin min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5"
      >
        {messages.length === 0 && !sending ? (
          <div className="flex h-full flex-col items-center justify-center gap-5 text-center">
            <span
              aria-hidden
              className="gold-ring flex h-14 w-14 items-center justify-center rounded-full border border-gold/40 bg-gold/10"
            >
              <Wand2 className="size-6 text-gold-light" />
            </span>
            <div>
              <p className="font-display text-lg font-semibold text-cream">
                Déléguez l&apos;orchestration
              </p>
              <p className="mx-auto mt-2 max-w-[36ch] text-[13px] leading-relaxed text-muted-foreground">
                Décrivez vos envies : l&apos;agent ajuste le thème, génère
                l&apos;invitation, ajoute vos invités et lance les envois.
              </p>
            </div>
            <ul className="flex flex-wrap justify-center gap-2" aria-label="Suggestions">
              {SUGGESTIONS.map((suggestion) => (
                <li key={suggestion}>
                  <button
                    type="button"
                    onClick={() => onSend(suggestion)}
                    className="rounded-full border border-gold/25 bg-gold/5 px-4 py-2 text-left text-[12px] leading-snug text-muted-foreground outline-none transition-all hover:border-gold/50 hover:bg-gold/10 hover:text-cream focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    {suggestion}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {messages.map((message) => {
          if (message.role === "user") {
            return (
              <div key={message.id} className="flex justify-end">
                <p className="max-w-[85%] rounded-2xl rounded-br-md border border-gold/30 bg-gold/15 px-4 py-2.5 text-[13px] leading-relaxed text-cream">
                  {message.content}
                </p>
              </div>
            );
          }

          if (message.role === "tool") {
            // Garde stricte : toolName peut être null (ou une valeur hors
            // registre) — on retombe sur une puce générique sans crash.
            const meta = (message.toolName
              ? TOOL_META[message.toolName]
              : undefined) ?? {
              label: message.toolName ?? "Outil",
              icon: Sparkles,
            };
            const Icon = meta.icon;
            return (
              <div key={message.id} className="flex justify-center">
                <div className="max-w-full rounded-xl border border-gold/25 bg-gold/5 px-4 py-2.5">
                  <p className="flex items-center gap-2 font-ui text-[10px] font-semibold uppercase tracking-[0.18em] text-gold-light">
                    <Icon className="size-3.5" aria-hidden />
                    {meta.label}
                  </p>
                  <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
                    {message.content}
                  </p>
                </div>
              </div>
            );
          }

          return (
            <div key={message.id} className="flex justify-start">
              <p className="max-w-[88%] whitespace-pre-line rounded-2xl rounded-bl-md border border-border bg-surface-2 px-4 py-2.5 text-[13px] leading-relaxed text-foreground/90">
                {message.content}
              </p>
            </div>
          );
        })}

        {sending ? (
          <div className="flex justify-start" aria-live="polite">
            <p className="flex items-center gap-2 rounded-2xl rounded-bl-md border border-border bg-surface-2 px-4 py-2.5 text-[13px] text-muted-foreground">
              <span className="flex gap-1" aria-hidden>
                <span className="size-1.5 animate-bounce rounded-full bg-gold [animation-delay:0ms]" />
                <span className="size-1.5 animate-bounce rounded-full bg-gold [animation-delay:150ms]" />
                <span className="size-1.5 animate-bounce rounded-full bg-gold [animation-delay:300ms]" />
              </span>
              L&apos;agent orchestre…
            </p>
          </div>
        ) : null}
      </div>

      {/* Composeur */}
      <form
        className="flex items-end gap-3 border-t border-gold/15 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <AeTextarea
          aria-label="Votre message à l'agent IA"
          placeholder="Ex. : Thème rose gold et ivoire, puis crée l'invitation…"
          value={draft}
          rows={2}
          className="min-h-[52px] flex-1 resize-none"
          disabled={sending}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <AeButton
          type="submit"
          size="icon"
          aria-label="Envoyer le message"
          disabled={sending || !draft.trim()}
        >
          <SendHorizonal aria-hidden />
        </AeButton>
      </form>
    </section>
  );
}
