"use client";

import * as React from "react";

import type {
  AiMessageDTO,
  AiSnapshotEvent,
  AiStage,
  WeddingSnapshot,
} from "@/lib/types";

/**
 * AE WEDDINGS — Hook du chat IA (Studio, Phase 6)
 *
 * Consomme le protocole SSE de POST /api/chat (fetch + ReadableStream —
 * EventSource ne supporte pas POST). Gère :
 *   - le message utilisateur optimiste (rendu instantané),
 *   - les étapes d'activité (stage : "L'IA rédige…"),
 *   - les deltas de texte streamés (partialText, affiché avec curseur),
 *   - la substitution par les DTOs serveur persistés (vérité absolue),
 *   - le snapshot tenant (rafraîchit l'aperçu live via previewVersion).
 *
 * Équivalent fonctionnel de useChat (Vercel AI SDK) adapté au protocole
 * de la plateforme et au gateway IA auto-hébergé.
 */

type UseAiChatOptions = {
  weddingId: string;
  initialMessages: AiMessageDTO[];
  /** Reçu à chaque snapshot (après exécution d'outils). */
  onSnapshot?: (event: AiSnapshotEvent) => void;
  /** Erreur transportable (réseau, 4xx/5xx, événement error). */
  onError?: (message: string) => void;
};

export function useAiChat({
  weddingId,
  initialMessages,
  onSnapshot,
  onError,
}: UseAiChatOptions) {
  const [messages, setMessages] = React.useState<AiMessageDTO[]>(initialMessages);
  const [isStreaming, setIsStreaming] = React.useState(false);
  const [stage, setStage] = React.useState<AiStage | null>(null);
  const [partialText, setPartialText] = React.useState("");

  // Refs pour garder les callbacks stables (pas de re-création de send).
  const onSnapshotRef = React.useRef(onSnapshot);
  const onErrorRef = React.useRef(onError);
  React.useEffect(() => {
    onSnapshotRef.current = onSnapshot;
    onErrorRef.current = onError;
  }, [onSnapshot, onError]);

  const abortRef = React.useRef<AbortController | null>(null);

  // Annulation propre si le composant se démonte en plein stream.
  React.useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const send = React.useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isStreaming) return;

      const optimisticId = `optimistic-${Date.now()}`;
      const optimistic: AiMessageDTO = {
        id: optimisticId,
        role: "user",
        content: trimmed,
        toolName: null,
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, optimistic]);
      setIsStreaming(true);
      setStage({ key: "analyse", label: "Analyse de votre demande…" });
      setPartialText("");

      const controller = new AbortController();
      abortRef.current = controller;

      /** Retire l'optimiste (remplacé par la vérité serveur). */
      const dropOptimistic = () =>
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ weddingId, message: trimmed }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(data?.error ?? "L'agent est momentanément indisponible.");
        }

        /* -------- Lecture du flux SSE ---------------------------------- */

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        const handleEvent = (raw: string) => {
          if (!raw.trim()) return;
          let event: { type: string; payload?: unknown };
          try {
            event = JSON.parse(raw) as { type: string; payload?: unknown };
          } catch {
            return; // trame incomplète : ignorée (sécurité)
          }

          switch (event.type) {
            case "message": {
              const dto = event.payload as AiMessageDTO;
              if (!dto?.id) return;
              // Le premier message "user" serveur remplace l'optimiste.
              setMessages((prev) => {
                const withoutOptimistic =
                  dto.role === "user"
                    ? prev.filter(
                        (m) => !(m.id === optimisticId && m.content === dto.content)
                      )
                    : prev.filter((m) => m.id !== optimisticId);
                return [...withoutOptimistic, dto];
              });
              // Un message assistant complet met fin à l'affichage streamé.
              if (dto.role === "assistant") {
                setPartialText("");
                setStage(null);
              }
              break;
            }
            case "stage":
              setStage(event.payload as AiStage);
              break;
            case "token": {
              const { delta } = event.payload as { delta: string };
              if (delta) setPartialText((prev) => prev + delta);
              setStage((prev) =>
                prev?.key === "redaction"
                  ? { key: "redaction", label: "L'IA rédige…" }
                  : prev
              );
              break;
            }
            case "snapshot":
              onSnapshotRef.current?.(event.payload as AiSnapshotEvent);
              break;
            case "error": {
              const { message: errorMessage } = event.payload as { message: string };
              throw new Error(errorMessage || "L'agent est momentanément indisponible.");
            }
            case "done":
              break;
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          // Les trames SSE sont séparées par une ligne vide.
          let separator = buffer.indexOf("\n\n");
          while (separator !== -1) {
            const frame = buffer.slice(0, separator);
            buffer = buffer.slice(separator + 2);
            for (const line of frame.split("\n")) {
              if (line.startsWith("data:")) handleEvent(line.slice(5).trim());
            }
            separator = buffer.indexOf("\n\n");
          }
        }

        // Reste non terminé par \n\n (trame finale).
        for (const line of buffer.split("\n")) {
          if (line.startsWith("data:")) handleEvent(line.slice(5).trim());
        }
      } catch (error) {
        if ((error as Error).name === "AbortError") {
          dropOptimistic();
          return;
        }
        dropOptimistic();
        onErrorRef.current?.(
          error instanceof Error
            ? error.message
            : "Une erreur est survenue. Réessayez."
        );
      } finally {
        abortRef.current = null;
        setIsStreaming(false);
        setStage(null);
        setPartialText("");
      }
    },
    [isStreaming, weddingId]
  );

  /** Arrête le flux en cours (bouton "Interrompre"). */
  const stop = React.useCallback(() => {
    abortRef.current?.abort();
  }, []);

  return { messages, isStreaming, stage, partialText, send, stop };
}
