"use client";

import * as React from "react";
import { Monitor, Smartphone, Wand2 } from "lucide-react";

import { cn } from "@/lib/utils";
import type { InvitationDTO } from "@/lib/types";
import { AeBadge } from "@/components/ae/ae-badge";

/**
 * AE WEDDINGS — Aperçu live de l'invitation
 *
 * Rend l'invitation principale dans une iframe sandboxée (aucun script),
 * rafraîchie automatiquement dès que l'agent génère une nouvelle version.
 * Bascule bureau / mobile pour valider le rendu sur les deux formats.
 */

type Device = "desktop" | "mobile";

export function PreviewPanel({
  invitations,
  weddingName,
}: {
  invitations: InvitationDTO[];
  weddingName: string;
}) {
  const [device, setDevice] = React.useState<Device>("desktop");

  const primary =
    invitations.find((invitation) => invitation.isPrimary) ?? invitations[0] ?? null;

  if (!primary) {
    return (
      <div className="flex h-full min-h-[420px] items-center justify-center rounded-xl border border-dashed border-gold/25 bg-gold/[0.03] p-8">
        <div className="max-w-sm text-center">
          <span
            aria-hidden
            className="gold-ring mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-gold/40 bg-gold/10"
          >
            <Wand2 className="size-6 text-gold-light" />
          </span>
          <p className="mt-4 font-display text-lg font-semibold text-cream">
            Aucune invitation pour l&apos;instant
          </p>
          <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
            Demandez à l&apos;agent : « Crée l&apos;invitation principale
            pour {weddingName} » — l&apos;aperçu apparaîtra ici, en direct.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-[420px] flex-col gap-3">
      {/* Barre d'outils de l'aperçu */}
      <div className="flex flex-wrap items-center gap-3 px-1">
        <AeBadge variant="outline">
          <Monitor aria-hidden className="size-3.5" />
          {primary.title}
        </AeBadge>
        <span className="text-[11px] text-muted-foreground">
          Mise à jour le{" "}
          {new Intl.DateTimeFormat("fr-FR", {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          }).format(new Date(primary.updatedAt))}
        </span>
        <div
          role="group"
          aria-label="Format d'aperçu"
          className="ml-auto flex items-center gap-1 rounded-full border border-gold/20 bg-surface-2/70 p-1"
        >
          <button
            type="button"
            onClick={() => setDevice("desktop")}
            aria-pressed={device === "desktop"}
            aria-label="Aperçu bureau"
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
              device === "desktop"
                ? "bg-gold/20 text-gold-light"
                : "text-muted-foreground hover:text-cream"
            )}
          >
            <Monitor aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => setDevice("mobile")}
            aria-pressed={device === "mobile"}
            aria-label="Aperçu mobile"
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
              device === "mobile"
                ? "bg-gold/20 text-gold-light"
                : "text-muted-foreground hover:text-cream"
            )}
          >
            <Smartphone aria-hidden className="size-4" />
          </button>
        </div>
      </div>

      {/* Scène de rendu */}
      <div className="scrollbar-thin relative min-h-0 flex-1 overflow-auto rounded-xl border border-gold/15 bg-[#080809] p-4">
        <iframe
          key={`${primary.id}-${primary.updatedAt}`}
          srcDoc={primary.htmlContent}
          title={`Aperçu de l'invitation ${primary.title} pour ${weddingName}`}
          sandbox=""
          loading="lazy"
          className={cn(
            "mx-auto block h-full min-h-[560px] rounded-lg border border-gold/10 bg-[#0f0f11] shadow-[0_18px_60px_rgba(0,0,0,0.5)] transition-[width] duration-300",
            device === "mobile" ? "w-[400px] max-w-full" : "w-full"
          )}
        />
      </div>
    </div>
  );
}
