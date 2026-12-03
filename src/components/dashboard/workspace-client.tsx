"use client";

import * as React from "react";
import { io } from "socket.io-client";
import { CalendarDays, Heart, MapPin } from "lucide-react";

import type {
  AiMessageDTO,
  RealtimeInvitationEvent,
  RealtimeRsvpEvent,
  WeddingSnapshot,
} from "@/lib/types";
import { RSVP_STATUS_META } from "@/lib/rsvp";
import { useToast } from "@/hooks/use-toast";
import { AeBadge } from "@/components/ae/ae-badge";
import { ChatPanel } from "@/components/dashboard/chat-panel";
import { GuestsPanel } from "@/components/dashboard/guests-panel";
import { PreviewPanel } from "@/components/dashboard/preview-panel";
import { ThemePanel } from "@/components/dashboard/theme-panel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/**
 * AE WEDDINGS — Espace de travail (client)
 *
 * Vue partagée : à gauche l'agent IA (chat + outils), à droite la
 * scène de résultats avec onglets — Aperçu live de l'invitation (iframe),
 * Invités, Thème. Chaque mutation est renvoyée par l'API sous forme de
 * snapshot complet, ce qui garantit une UI toujours cohérente.
 */

type WorkspaceProps = {
  initial: WeddingSnapshot;
  initialMessages: AiMessageDTO[];
};

export function WorkspaceClient({ initial, initialMessages }: WorkspaceProps) {
  const { toast } = useToast();
  const [snapshot, setSnapshot] = React.useState<WeddingSnapshot>(initial);
  const [messages, setMessages] = React.useState<AiMessageDTO[]>(initialMessages);
  const [sending, setSending] = React.useState(false);
  const messagesRef = React.useRef<HTMLDivElement | null>(null);

  const { wedding } = snapshot;

  /* ------------------------- Chat ------------------------------- */

  const handleSend = React.useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || sending) return;

      setSending(true);
      // Message optimiste : rendu immédiat côté client.
      const optimistic: AiMessageDTO = {
        id: `optimistic-${Date.now()}`,
        role: "user",
        content: trimmed,
        toolName: null,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimistic]);

      try {
        const res = await fetch(`/api/weddings/${wedding.id}/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: trimmed }),
        });
        const data = (await res.json().catch(() => null)) as
          | { messages?: AiMessageDTO[]; snapshot?: WeddingSnapshot; error?: string }
          | null;

        if (!res.ok || !data?.messages || !data.snapshot) {
          throw new Error(data?.error ?? "L'agent est momentanément indisponible.");
        }

        // Remplace l'optimiste par la vérité serveur (user + tool + assistant).
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== optimistic.id),
          ...data.messages!,
        ]);
        setSnapshot(data.snapshot);
      } catch (error) {
        setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
        toast({
          title: "Agent IA indisponible",
          description:
            error instanceof Error
              ? error.message
              : "Une erreur est survenue. Réessayez.",
          variant: "destructive",
        });
      } finally {
        setSending(false);
      }
    },
    [sending, toast, wedding.id]
  );

  /* --------------------- Invités -------------------------------- */

  const handleGuestsChange = React.useCallback((guests: WeddingSnapshot["guests"]) => {
    setSnapshot((prev) => ({ ...prev, guests }));
  }, []);

  /* ---------------- Temps réel (RSVP / invitation) --------------- */

  // Socket.IO : le workspace rejoint le salon du mariage et reçoit les
  // réponses RSVP du portail invité ainsi que les invitations régénérées
  // (par exemple depuis un autre onglet). Les toasts passent par une ref
  // pour garder l'effet stable (un seul socket par mariage).
  const toastRef = React.useRef(toast);
  React.useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  React.useEffect(() => {
    const socketInstance = io("/?XTransformPort=3003", {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
      timeout: 10000,
    });

    socketInstance.on("connect", () => {
      socketInstance.emit("join:wedding", { weddingId: wedding.id });
    });

    socketInstance.on("rsvp:update", (event: RealtimeRsvpEvent) => {
      const guest = event?.guest;
      if (!guest?.id) return;

      setSnapshot((prev) => {
        const exists = prev.guests.some((g) => g.id === guest.id);
        if (!exists) return prev;
        return {
          ...prev,
          // Payload minimal (sans email/token) : on conserve les champs
          // complets de la ligne existante, seuls le statut et le message
          // alimentaire sont rafraîchis.
          guests: prev.guests.map((g) =>
            g.id === guest.id
              ? {
                  ...g,
                  rsvpStatus: guest.rsvpStatus,
                  dietaryReqs: guest.dietaryReqs,
                }
              : g
          ),
        };
      });

      const meta = RSVP_STATUS_META[guest.rsvpStatus as keyof typeof RSVP_STATUS_META];
      if (meta?.phrase) {
        toastRef.current({
          title: "Réponse RSVP",
          description: `${guest.name} ${meta.phrase}.`,
        });
      }
    });

    socketInstance.on("invitation:update", (event: RealtimeInvitationEvent) => {
      const invitation = event?.invitation;
      if (!invitation?.id) return;

      setSnapshot((prev) => {
        const exists = prev.invitations.some((i) => i.id === invitation.id);
        const invitations = exists
          ? prev.invitations.map((i) => (i.id === invitation.id ? invitation : i))
          : [invitation, ...prev.invitations];
        return { ...prev, invitations };
      });
    });

    return () => {
      socketInstance.disconnect();
    };
  }, [wedding.id]);

  /* --------------------- Auto-scroll chat ------------------------ */

  React.useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  const dateLabel = wedding.date
    ? new Intl.DateTimeFormat("fr-FR", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(new Date(wedding.date))
    : null;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6 lg:py-10">
      {/* En-tête du mariage */}
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <AeBadge variant="gold">
            <Heart aria-hidden />
            Espace mariage
          </AeBadge>
          <AeBadge variant="outline">Tenant {wedding.slug}</AeBadge>
        </div>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <h1 className="font-display text-3xl font-bold leading-tight text-cream sm:text-4xl">
            {wedding.name}
          </h1>
          <ul className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-muted-foreground">
            {dateLabel ? (
              <li className="flex items-center gap-2">
                <CalendarDays aria-hidden className="size-3.5 text-gold" />
                <span className="capitalize">{dateLabel}</span>
              </li>
            ) : null}
            {wedding.location ? (
              <li className="flex items-center gap-2">
                <MapPin aria-hidden className="size-3.5 text-gold" />
                {wedding.location}
              </li>
            ) : null}
          </ul>
        </div>
      </header>

      {/* Vue partagée : agent IA <-> scène de résultats */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 xl:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
        <ChatPanel
          weddingName={wedding.name}
          messages={messages}
          sending={sending}
          onSend={handleSend}
          messagesRef={messagesRef}
          className="min-h-[620px] xl:max-h-[calc(100vh-14rem)]"
        />

        <Tabs
          defaultValue="preview"
          className="flex min-h-[620px] flex-col gap-0 rounded-2xl border border-gold/20 bg-surface/50 backdrop-blur-xl xl:max-h-[calc(100vh-14rem)]"
        >
          <TabsList className="mx-4 mt-4 grid h-11 w-[calc(100%-2rem)] grid-cols-3 rounded-full border border-gold/15 bg-surface-2/80 p-1">
            <TabsTrigger
              value="preview"
              className="rounded-full font-ui text-[12px] font-semibold uppercase tracking-[0.14em] text-muted-foreground data-[state=active]:bg-gold/15 data-[state=active]:text-gold-light"
            >
              Aperçu live
            </TabsTrigger>
            <TabsTrigger
              value="guests"
              className="rounded-full font-ui text-[12px] font-semibold uppercase tracking-[0.14em] text-muted-foreground data-[state=active]:bg-gold/15 data-[state=active]:text-gold-light"
            >
              Invités · {snapshot.guests.length}
            </TabsTrigger>
            <TabsTrigger
              value="theme"
              className="rounded-full font-ui text-[12px] font-semibold uppercase tracking-[0.14em] text-muted-foreground data-[state=active]:bg-gold/15 data-[state=active]:text-gold-light"
            >
              Thème
            </TabsTrigger>
          </TabsList>

          <TabsContent value="preview" className="mt-4 min-h-0 flex-1 outline-none">
            <PreviewPanel invitations={snapshot.invitations} weddingName={wedding.name} />
          </TabsContent>
          <TabsContent value="guests" className="mt-4 min-h-0 flex-1 outline-none">
            <GuestsPanel
              wedding={snapshot.wedding}
              guests={snapshot.guests}
              onGuestsChange={handleGuestsChange}
            />
          </TabsContent>
          <TabsContent value="theme" className="mt-4 min-h-0 flex-1 outline-none">
            <ThemePanel
              theme={snapshot.wedding.themeConfig}
              invitations={snapshot.invitations}
            />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
