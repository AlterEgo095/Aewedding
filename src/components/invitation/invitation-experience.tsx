"use client";

import * as React from "react";
import Link from "next/link";
import { io } from "socket.io-client";
import { REALTIME_URL } from "@/lib/realtime";
import { motion, useReducedMotion } from "framer-motion";
import { ExternalLink, Mail, MapPin } from "lucide-react";

import type { PortalGuestDTO, PortalWeddingDTO, RealtimeInvitationEvent, RealtimeRsvpEvent } from "@/lib/types";
import { EnvelopeIntro } from "@/components/invitation/envelope-intro";
import { InvitationFrame } from "@/components/invitation/invitation-frame";
import { RsvpForm } from "@/components/invitation/rsvp-form";

/**
 * AE WEDDINGS — Expérience d'invitation du portail invité
 *
 * Deux temps :
 *   1. "enveloppe" — sceau de cire, ouverture animée (skippée si
 *      prefers-reduced-motion) ;
 *   2. "révélée"   — invitation complète (iframe isolée) + formulaire RSVP.
 *
 * Temps réel : rejoint son salon PERSONNEL `guest:{token}` du micro-service
 * Socket.IO (le token UUID sert de capacité — aucun événement d'autres
 * invités ne transite vers ce navigateur) :
 *   - rsvp:update       -> resynchronise le statut (réponse depuis un
 *                          autre onglet/appareil de l'invité) ;
 *   - invitation:update -> l'invitation régénérée par l'IA s'affiche en
 *                          direct pendant la consultation.
 */

type InvitationExperienceProps = {
  wedding: PortalWeddingDTO;
  /** Token personnel de l'invité (paramètre d'URL, jamais en base exposée). */
  token: string;
  guest: PortalGuestDTO;
  initialInvitationHtml: string;
};

export function InvitationExperience({
  wedding,
  token,
  guest: initialGuest,
  initialInvitationHtml,
}: InvitationExperienceProps) {
  const prefersReduced = useReducedMotion();
  const [phase, setPhase] = React.useState<"envelope" | "revealed">("envelope");
  const [guest, setGuest] = React.useState<PortalGuestDTO>(initialGuest);
  const [invitationHtml, setInvitationHtml] = React.useState(initialInvitationHtml);

  /* ------------------------- Temps réel ------------------------- */

  React.useEffect(() => {
    // Ne se connecte qu'une fois l'invitation révélée (les mises à jour
    // pendant l'intro seraient invisibles ; la page est déjà à jour).
    if (phase !== "revealed") return;

    const socketInstance = io(REALTIME_URL, {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
      timeout: 10000,
    });

    socketInstance.on("connect", () => {
      // Salon personnel : le token est la capacité d'accès. Seuls les
      // événements de CET invité (écho RSVP, invitation mise à jour) y
      // sont diffusés — aucune donnée d'autres invités ne transite.
      socketInstance.emit("join:guest", { token });
    });

    socketInstance.on(
      "rsvp:update",
      (event: RealtimeRsvpEvent) => {
        if (event?.guest?.id !== guest.id) return;
        setGuest((prev) => ({
          ...prev,
          rsvpStatus: event.guest.rsvpStatus,
          dietaryReqs: event.guest.dietaryReqs,
        }));
      }
    );

    socketInstance.on(
      "invitation:update",
      (event: RealtimeInvitationEvent) => {
        if (event?.invitation?.htmlContent) {
          setInvitationHtml(event.invitation.htmlContent);
        }
      }
    );

    return () => {
      socketInstance.disconnect();
    };
  }, [phase, token, guest.id]);

  /* --------------------------- Rendu --------------------------- */

  const dateLabel = wedding.date
    ? new Intl.DateTimeFormat("fr-FR", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(new Date(wedding.date))
    : null;

  const revealedVariants = {
    hidden: { opacity: 0, y: 24 },
    visible: {
      opacity: 1,
      y: 0,
      transition: prefersReduced
        ? { duration: 0 }
        : { duration: 0.7, ease: [0.22, 1, 0.36, 1] as const },
    },
  };

  return (
    <div className="relative flex min-h-screen flex-col">
      {/* Halos décoratifs (identiques au reste du design system) */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(720px_340px_at_50%_-8%,rgba(212,175,55,0.14),transparent_70%)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[360px] bg-[radial-gradient(640px_300px_at_50%_108%,rgba(212,175,55,0.10),transparent_70%)]"
      />

      {/* En-tête minimal (identité, sans navigation marketing) */}
      <header className="relative z-10 flex items-center justify-between px-4 py-5 sm:px-8">
        <p className="font-ui text-[11px] font-semibold uppercase tracking-[0.3em] text-gold/80">
          AE Weddings
        </p>
        <div className="flex items-center gap-3">
          <p className="font-display text-sm text-muted-foreground">{wedding.name}</p>
          {/* Phase 5 : l'invitation est désormais rattachée au site public. */}
          <Link
            href={`/m/${wedding.slug}`}
            className="inline-flex items-center gap-1.5 rounded-full border border-gold/30 px-3 py-1.5 font-ui text-[10px] font-semibold uppercase tracking-[0.16em] text-gold/90 transition-colors hover:border-gold/60 hover:bg-accent motion-reduce:transition-none"
            aria-label={`Découvrir le site du mariage ${wedding.name}`}
          >
            <ExternalLink aria-hidden className="size-3" />
            Site du mariage
          </Link>
        </div>
      </header>

      <main className="relative z-10 flex-1">
        {phase === "envelope" ? (
          <section className="flex min-h-[calc(100vh-140px)] items-center justify-center px-4 py-10">
            <EnvelopeIntro
              weddingName={wedding.name}
              guestName={guest.name}
              onComplete={() => setPhase("revealed")}
            />
          </section>
        ) : (
          <motion.section
            initial="hidden"
            animate="visible"
            variants={revealedVariants}
            className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 pb-20 pt-6 sm:px-6"
          >
            {/* Ligne d'info mariage */}
            <div className="flex flex-col items-center gap-2 text-center">
              <p className="font-ui text-[11px] font-semibold uppercase tracking-[0.3em] text-gold/80">
                Invitation officielle
              </p>
              <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-[13px] text-muted-foreground">
                {dateLabel ? (
                  <li className="flex items-center gap-2">
                    <Mail aria-hidden className="size-3.5 text-gold" />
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

            {/* Invitation générée par l'IA (iframe isolée, mise à jour en direct) */}
            <InvitationFrame
              htmlContent={invitationHtml}
              weddingName={wedding.name}
            />

            {/* RSVP */}
            <RsvpForm
              slug={wedding.slug}
              token={token}
              weddingName={wedding.name}
              guest={guest}
              onGuestUpdated={setGuest}
            />

            <p className="text-center text-[11px] uppercase tracking-[0.3em] text-muted-foreground/50">
              AE Weddings · Invitations sur-mesure assistées par IA
            </p>
          </motion.section>
        )}
      </main>
    </div>
  );
}
