"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarDays,
  ExternalLink,
  Heart,
  MapPin,
} from "lucide-react";

import type { AiMessageDTO, WeddingSnapshot } from "@/lib/types";
import { RSVP_STATUS_META } from "@/lib/rsvp";
import { REALTIME_URL } from "@/lib/realtime";
import { useToast } from "@/hooks/use-toast";
import { AeBadge } from "@/components/ae/ae-badge";
import { AeButton } from "@/components/ae/ae-button";
import { AiChatPanel } from "@/components/manager/ai-studio/ai-chat-panel";
import { AiPreviewPanel } from "@/components/manager/ai-studio/ai-preview-panel";
import { useAiChat } from "@/components/manager/ai-studio/use-ai-chat";

/**
 * AE WEDDINGS — Studio IA (Phase 6) : vue scindée
 *
 * GAUCHE  : conversation streamée avec l'agent (glassmorphism Or & Noir).
 * DROITE  : aperçu live (site public /m/{slug} ou invitation principale)
 *           rafraîchi INSTANTANÉMENT à chaque événement `snapshot` du flux
 *           (iframe re-montée via key + router.refresh pour les RSC).
 *
 * Responsive : colonnes empilées sous xl (chat d'abord, aperçu ensuite),
 * côte à côte sur desktop. Le socket temps réel RSVP/invitation du salon
 * `wedding:{id}` est conservé pour les toasts de réponses invités.
 */

export function AiStudio({
  initialSnapshot,
  initialMessages,
}: {
  initialSnapshot: WeddingSnapshot;
  initialMessages: AiMessageDTO[];
}) {
  const router = useRouter();
  const { toast } = useToast();

  const [snapshot, setSnapshot] = React.useState<WeddingSnapshot>(initialSnapshot);
  const [previewVersion, setPreviewVersion] = React.useState(0);

  const { wedding } = snapshot;

  /* ---------------- Chat (SSE) -------------------------------------- */

  const handleSnapshot = React.useCallback(
    (event: { snapshot: WeddingSnapshot; previewVersion: number }) => {
      setSnapshot(event.snapshot);
      setPreviewVersion(event.previewVersion);
      router.refresh();
    },
    [router]
  );

  const handleError = React.useCallback(
    (message: string) => {
      toast({
        title: "Agent IA indisponible",
        description: message,
        variant: "destructive",
      });
    },
    [toast]
  );

  const { messages, isStreaming, stage, partialText, send, stop } = useAiChat({
    weddingId: wedding.id,
    initialMessages,
    onSnapshot: handleSnapshot,
    onError: handleError,
  });

  /* ---------------- Temps réel RSVP (salon du mariage) --------------- */

  const toastRef = React.useRef(toast);
  React.useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  const socketRef = React.useRef<import("socket.io-client").Socket | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    import("socket.io-client").then(({ io }) => {
      if (cancelled) return;
      const socketInstance = io(REALTIME_URL, {
        transports: ["websocket", "polling"],
        reconnection: true,
        reconnectionAttempts: 5,
        reconnectionDelay: 1000,
        timeout: 10000,
      });
      socketRef.current = socketInstance;
      socketInstance.on("connect", () => {
        socketInstance.emit("join:wedding", { weddingId: wedding.id });
      });
      socketInstance.on(
        "rsvp:update",
        (event: { guest?: { id: string; name: string; rsvpStatus: string; dietaryReqs: string | null } }) => {
          const guest = event?.guest;
          if (!guest?.id) return;
          const meta =
            RSVP_STATUS_META[guest.rsvpStatus as keyof typeof RSVP_STATUS_META];
          if (meta?.phrase) {
            toastRef.current({
              title: "Réponse RSVP",
              description: `${guest.name} ${meta.phrase}.`,
            });
          }
        }
      );
    });
    return () => {
      cancelled = true;
      socketRef.current?.disconnect();
    };
  }, [wedding.id]);

  /* ---------------- En-tête ----------------------------------------- */

  const dateLabel = wedding.date
    ? new Intl.DateTimeFormat("fr-FR", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(new Date(wedding.date))
    : null;

  const isPublished = wedding.status === "published" && !wedding.suspendedAt;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Barre supérieure */}
      <header className="sticky top-0 z-20 border-b border-gold/15 bg-surface/70 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <AeButton
            variant="ghost"
            size="sm"
            asChild
            className="gap-2"
          >
            <Link href={`/dashboard/${wedding.id}`}>
              <ArrowLeft aria-hidden className="size-4" />
              Espace Gestionnaire
            </Link>
          </AeButton>

          <div className="hidden h-6 w-px bg-gold/20 sm:block" aria-hidden />

          <h1 className="min-w-0 flex-1 truncate font-display text-lg font-bold text-cream">
            Studio IA
            <span className="ml-2 hidden text-sm font-normal text-muted-foreground sm:inline">
              {wedding.name}
            </span>
          </h1>

          <div className="flex items-center gap-2">
            <AeBadge variant={isPublished ? "gold" : "outline"}>
              <Heart aria-hidden className="size-3" />
              {isPublished ? "Site publié" : "Brouillon"}
            </AeBadge>
            {isPublished ? (
              <AeButton variant="outline" size="sm" asChild className="gap-2">
                <a href={`/m/${wedding.slug}`} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden className="size-3.5" />
                  Voir le site
                </a>
              </AeButton>
            ) : null}
          </div>
        </div>
      </header>

      {/* Contexte du mariage */}
      <div className="mx-auto w-full max-w-[1600px] px-4 pt-5 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-muted-foreground">
          {dateLabel ? (
            <span className="flex items-center gap-2">
              <CalendarDays aria-hidden className="size-3.5 text-gold" />
              <span className="capitalize">{dateLabel}</span>
            </span>
          ) : null}
          {wedding.location ? (
            <span className="flex items-center gap-2">
              <MapPin aria-hidden className="size-3.5 text-gold" />
              {wedding.location}
            </span>
          ) : null}
          <span className="flex items-center gap-2">
            <Heart aria-hidden className="size-3.5 text-gold" />
            {snapshot.guests.length} invité(s) ·{" "}
            {snapshot.guests.filter((g) => g.rsvpStatus === "confirmed").length} confirmation(s)
          </span>
        </div>
      </div>

      {/* Vue scindée : conversation <-> aperçu live */}
      <main className="mx-auto grid w-full max-w-[1600px] min-h-0 flex-1 grid-cols-1 gap-6 px-4 py-6 sm:px-6 xl:grid-cols-[minmax(0,470px)_minmax(0,1fr)]">
        <AiChatPanel
          weddingName={wedding.name}
          messages={messages}
          stage={stage}
          partialText={partialText}
          isStreaming={isStreaming}
          onSend={send}
          onStop={stop}
          className="min-h-[560px] xl:h-[calc(100vh-13.5rem)] xl:max-h-[900px]"
        />
        <AiPreviewPanel
          wedding={wedding}
          snapshot={snapshot}
          previewVersion={previewVersion}
          className="min-h-[560px] xl:h-[calc(100vh-13.5rem)] xl:max-h-[900px]"
        />
      </main>
    </div>
  );
}
