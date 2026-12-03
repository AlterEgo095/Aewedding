"use client";

import * as React from "react";
import Link from "next/link";
import {
  Armchair,
  CalendarDays,
  Heart,
  Images,
  LayoutList,
  MapPin,
  Rocket,
  Settings2,
  ShieldAlert,
  Sparkles,
  Users,
} from "lucide-react";

import type { ManagerSnapshot } from "@/lib/types";
import { AeBadge } from "@/components/ae/ae-badge";
import { AeButton } from "@/components/ae/ae-button";
import { GuestsPanel } from "@/components/dashboard/guests-panel";
import { GalleryManager } from "@/components/manager/gallery-manager";
import { ProgramManager } from "@/components/manager/program-manager";
import { PublishPanel } from "@/components/manager/publish-panel";
import { SeatingManager } from "@/components/manager/seating-manager";
import { SettingsForm } from "@/components/manager/settings-form";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/**
 * AE WEDDINGS — Espace Gestionnaire (client)
 *
 * Conteneur à onglets du périmètre d'un mariage :
 * Paramètres · Galerie · Programme · Invités · Plan de table · Publication.
 * Chaque onglet reçoit sa tranche d'état et notifie le conteneur via des
 * callbacks — source unique de vérité, pas de divergences entre onglets
 * (ex. la couverture est partagée entre Galerie et Publication).
 */

const TAB_TRIGGER_CLASS =
  "shrink-0 whitespace-nowrap rounded-full font-ui text-[12px] font-semibold uppercase tracking-[0.14em] text-muted-foreground data-[state=active]:bg-gold/15 data-[state=active]:text-gold-light";

function formatLongDate(date: string | null): string | null {
  if (!date) return null;
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);
}

type ManagerWorkspaceProps = {
  initial: ManagerSnapshot;
  canWrite: boolean;
  viewerLabel: string;
};

export function ManagerWorkspace({
  initial,
  canWrite,
  viewerLabel,
}: ManagerWorkspaceProps) {
  const [wedding, setWedding] = React.useState(initial.wedding);
  const [guests, setGuests] = React.useState(initial.guests);
  const [media, setMedia] = React.useState(initial.media);
  const [program, setProgram] = React.useState(initial.program);
  const [tables, setTables] = React.useState(initial.tables);

  // Miroir synchrone de `media` : permet à handleCoverChange de résoudre
  // l'URL même pendant une boucle d'uploads (les props sont en avance de phase).
  const mediaRef = React.useRef(initial.media);

  const handleWeddingChange = React.useCallback((next: ManagerSnapshot["wedding"]) => {
    setWedding(next);
  }, []);

  const handleCoverChange = React.useCallback((mediaId: string | null) => {
    setWedding((prev) => ({
      ...prev,
      coverMediaId: mediaId,
      coverMediaUrl:
        mediaId === null
          ? null
          : (mediaRef.current.find((m) => m.id === mediaId)?.url ?? null),
    }));
    setMedia((prev) => prev.map((m) => ({ ...m, isCover: m.id === mediaId })));
  }, []);

  const handleMediaChange = React.useCallback((next: ManagerSnapshot["media"]) => {
    mediaRef.current = next;
    setMedia(next);
  }, []);

  const handleProgramChange = React.useCallback((next: ManagerSnapshot["program"]) => {
    setProgram(next);
  }, []);

  const handleGuestsChange = React.useCallback((next: ManagerSnapshot["guests"]) => {
    setGuests(next);
  }, []);

  const handleTablesChange = React.useCallback((next: ManagerSnapshot["tables"]) => {
    setTables(next);
  }, []);

  const dateLabel = formatLongDate(wedding.date);
  const isSuspended = wedding.suspendedAt !== null;
  const statusMeta = isSuspended
    ? { label: "Suspendu", variant: "muted" as const, icon: ShieldAlert }
    : wedding.status === "published"
      ? { label: "Publié", variant: "solid" as const, icon: Rocket }
      : { label: "Brouillon", variant: "outline" as const, icon: Settings2 };

  const StatusIcon = statusMeta.icon;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6 lg:py-10">
      {/* En-tête du mariage */}
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <AeBadge variant="gold">
            <Heart aria-hidden />
            Espace gestionnaire
          </AeBadge>
          <AeBadge variant={statusMeta.variant}>
            <StatusIcon aria-hidden />
            {statusMeta.label}
          </AeBadge>
          <AeBadge variant="outline">Lien public : /m/{wedding.slug}</AeBadge>
        </div>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h1 className="font-display text-3xl font-bold leading-tight text-cream sm:text-4xl">
              {wedding.name}
            </h1>
            <ul className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-muted-foreground">
              {dateLabel ? (
                <li className="flex items-center gap-2">
                  <CalendarDays aria-hidden className="size-3.5 text-gold" />
                  <span className="capitalize">{dateLabel}</span>
                </li>
              ) : null}
              {wedding.venueName || wedding.location ? (
                <li className="flex items-center gap-2">
                  <MapPin aria-hidden className="size-3.5 text-gold" />
                  <span className="truncate">
                    {[wedding.venueName, wedding.location].filter(Boolean).join(" — ")}
                  </span>
                </li>
              ) : null}
              <li className="flex items-center gap-2">
                <Sparkles aria-hidden className="size-3.5 text-gold" />
                <span className="truncate">Connecté : {viewerLabel}</span>
              </li>
            </ul>
          </div>
          <AeButton variant="dark" size="sm" asChild className="shrink-0">
            <Link href={`/manager/${wedding.id}/ai-studio`}>
              <Sparkles aria-hidden />
              Studio IA
            </Link>
          </AeButton>
        </div>

        {isSuspended ? (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4"
          >
            <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
            <p className="text-sm leading-relaxed text-foreground">
              <span className="font-semibold">Site suspendu par l&apos;administration.</span>{" "}
              Le site public est inaccessible (404) tant que le Super Admin ne l&apos;a pas
              réactivé. Vous pouvez continuer à préparer le contenu.
            </p>
          </div>
        ) : null}
      </header>

      {/* Onglets du périmètre */}
      <Tabs defaultValue="settings" className="flex flex-col gap-0">
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-full border border-gold/15 bg-surface-2/80 p-1.5 md:justify-center">
          <TabsTrigger value="settings" className={TAB_TRIGGER_CLASS}>
            <Settings2 aria-hidden className="size-3.5" />
            Paramètres
          </TabsTrigger>
          <TabsTrigger value="gallery" className={TAB_TRIGGER_CLASS}>
            <Images aria-hidden className="size-3.5" />
            Galerie · {media.length}
          </TabsTrigger>
          <TabsTrigger value="program" className={TAB_TRIGGER_CLASS}>
            <LayoutList aria-hidden className="size-3.5" />
            Programme · {program.length}
          </TabsTrigger>
          <TabsTrigger value="guests" className={TAB_TRIGGER_CLASS}>
            <Users aria-hidden className="size-3.5" />
            Invités · {guests.length}
          </TabsTrigger>
          <TabsTrigger value="seating" className={TAB_TRIGGER_CLASS}>
            <Armchair aria-hidden className="size-3.5" />
            Plan de table · {tables.length}
          </TabsTrigger>
          <TabsTrigger value="publish" className={TAB_TRIGGER_CLASS}>
            <Rocket aria-hidden className="size-3.5" />
            Publication
          </TabsTrigger>
        </TabsList>

        <TabsContent value="settings" className="mt-6 outline-none">
          <SettingsForm wedding={wedding} canWrite={canWrite} onSaved={handleWeddingChange} />
        </TabsContent>

        <TabsContent value="gallery" className="mt-6 outline-none">
          <GalleryManager
            weddingId={wedding.id}
            media={media}
            canWrite={canWrite}
            onMediaChange={handleMediaChange}
            onCoverChange={handleCoverChange}
          />
        </TabsContent>

        <TabsContent value="program" className="mt-6 outline-none">
          <ProgramManager
            weddingId={wedding.id}
            program={program}
            canWrite={canWrite}
            onProgramChange={handleProgramChange}
          />
        </TabsContent>

        <TabsContent value="guests" className="mt-6 outline-none">
          <GuestsPanel
            wedding={wedding}
            guests={guests}
            tables={tables}
            canWrite={canWrite}
            onGuestsChange={handleGuestsChange}
          />
        </TabsContent>

        <TabsContent value="seating" className="mt-6 outline-none">
          <SeatingManager
            weddingId={wedding.id}
            guests={guests}
            tables={tables}
            canWrite={canWrite}
            onGuestsChange={handleGuestsChange}
            onTablesChange={handleTablesChange}
          />
        </TabsContent>

        <TabsContent value="publish" className="mt-6 outline-none">
          <PublishPanel
            wedding={wedding}
            mediaCount={media.length}
            programCount={program.length}
            canWrite={canWrite}
            onWeddingChange={handleWeddingChange}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
