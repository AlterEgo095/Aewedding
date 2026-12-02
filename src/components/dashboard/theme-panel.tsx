"use client";

import { Palette, Sparkles, Type } from "lucide-react";

import type { InvitationDTO } from "@/lib/types";
import type { ThemeConfig } from "@/lib/types";
import { AeBadge } from "@/components/ae/ae-badge";

/**
 * AE WEDDINGS — Panneau du thème actif
 *
 * Lecture seule : le thème est muté par l'agent IA (outil
 * updateWeddingTheme) afin que toute la direction artistique — site,
 * invitations — reste cohérente sous une seule autorité créative.
 */

function Swatch({ label, color }: { label: string; color: string }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <span
        aria-hidden
        className="h-12 w-full rounded-xl border border-gold/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
        style={{ backgroundColor: color }}
      />
      <span className="font-ui text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
        {label}
      </span>
      <span className="text-[11px] text-cream/80">{color}</span>
    </div>
  );
}

export function ThemePanel({
  theme,
  invitations,
}: {
  theme: ThemeConfig | null;
  invitations: InvitationDTO[];
}) {
  if (!theme) {
    return (
      <div className="flex h-full min-h-[420px] items-center justify-center rounded-xl border border-dashed border-gold/25 bg-gold/[0.03] p-8 text-center">
        <div className="max-w-sm">
          <Palette aria-hidden className="mx-auto size-7 text-gold" />
          <p className="mt-3 font-display text-lg font-semibold text-cream">
            Thème non défini
          </p>
          <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
            Demandez à l&apos;agent : « Change le thème en bleu nuit et argent
            », et la direction artistique du mariage s&apos;alignera partout.
          </p>
        </div>
      </div>
    );
  }

  const primary = invitations.find((i) => i.isPrimary) ?? invitations[0] ?? null;

  return (
    <div className="scrollbar-thin h-full min-h-[420px] space-y-6 overflow-y-auto px-1 pb-2">
      <div className="rounded-xl border border-gold/15 bg-surface-2/40 p-5">
        <AeBadge variant="gold" className="mb-3">
          <Sparkles aria-hidden />
          Ambiance
        </AeBadge>
        <p className="font-display text-xl font-semibold text-cream">{theme.vibe}</p>
        {theme.description ? (
          <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
            {theme.description}
          </p>
        ) : null}
      </div>

      <div className="rounded-xl border border-gold/15 bg-surface-2/40 p-5">
        <p className="mb-4 flex items-center gap-2 font-ui text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-light">
          <Palette aria-hidden className="size-4" />
          Palette
        </p>
        <div className="grid grid-cols-3 gap-3">
          <Swatch label="Principale" color={theme.palette.primary} />
          <Swatch label="Fond" color={theme.palette.background} />
          <Swatch label="Accent" color={theme.palette.accent} />
        </div>
      </div>

      <div className="rounded-xl border border-gold/15 bg-surface-2/40 p-5">
        <p className="mb-3 flex items-center gap-2 font-ui text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-light">
          <Type aria-hidden className="size-4" />
          Typographie
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-gold/10 bg-surface/70 px-4 py-3">
            <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Titres</p>
            <p className="mt-1 text-lg text-cream" style={{ fontFamily: `"${theme.typography.display}", serif` }}>
              {theme.typography.display}
            </p>
          </div>
          <div className="rounded-lg border border-gold/10 bg-surface/70 px-4 py-3">
            <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Texte</p>
            <p className="mt-1 text-lg text-cream" style={{ fontFamily: `"${theme.typography.body}", sans-serif` }}>
              {theme.typography.body}
            </p>
          </div>
        </div>
      </div>

      {primary ? (
        <div className="rounded-xl border border-gold/15 bg-surface-2/40 p-5">
          <p className="font-ui text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-light">
            Invitation principale
          </p>
          <p className="mt-2 text-sm text-cream">{primary.title}</p>
          <p className="mt-1 text-[12px] text-muted-foreground">
            Générée le{" "}
            {new Intl.DateTimeFormat("fr-FR", {
              day: "numeric",
              month: "long",
              year: "numeric",
            }).format(new Date(primary.createdAt))}
            {" · "}
            style : {(() => {
              try {
                const meta = JSON.parse(primary.designMeta ?? "{}") as { style?: string };
                return meta.style ?? theme.vibe;
              } catch {
                return theme.vibe;
              }
            })()}
          </p>
        </div>
      ) : null}
    </div>
  );
}
