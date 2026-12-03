"use client";

import * as React from "react";
import {
  ExternalLink,
  Globe,
  Heart,
  Monitor,
  RotateCw,
  Smartphone,
  Wand2,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { WeddingDTO, WeddingSnapshot } from "@/lib/types";
import { AeBadge } from "@/components/ae/ae-badge";
import { AeButton } from "@/components/ae/ae-button";

/**
 * AE WEDDINGS — Aperçu live du Studio IA (Phase 6)
 *
 * Deux sources prévisualisables :
 *   - "invitation" : l'invitation principale (iframe sandboxée, srcDoc) ;
 *   - "site"       : le site public réel /m/{slug} (iframe src) — uniquement
 *     si le mariage est publié et non suspendu.
 *
 * MÉCANISME DE RAFRAÎCHISSEMENT : chaque événement `snapshot` du flux SSE
 * incrément `previewVersion` ; l'iframe est re-montée via sa prop `key`
 * (remontage instantané, sans état résiduel) + bouton de rafraîchissement
 * manuel. router.refresh() synchronise en parallèle les Server Components.
 */

type PreviewMode = "invitation" | "site";
type Device = "desktop" | "mobile";

function ModeToggle({
  mode,
  onChange,
  canPreviewSite,
}: {
  mode: PreviewMode;
  onChange: (mode: PreviewMode) => void;
  canPreviewSite: boolean;
}) {
  const options: { key: PreviewMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: "invitation", label: "Invitation", icon: Wand2 },
    { key: "site", label: "Site public", icon: Globe },
  ];
  return (
    <div
      role="group"
      aria-label="Source de l'aperçu"
      className="flex items-center gap-1 rounded-full border border-gold/20 bg-surface-2/70 p-1"
    >
      {options.map((option) => {
        const Icon = option.icon;
        const active = mode === option.key && (option.key !== "site" || canPreviewSite);
        return (
          <button
            key={option.key}
            type="button"
            onClick={() => onChange(option.key)}
            disabled={option.key === "site" && !canPreviewSite}
            aria-pressed={active}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold uppercase tracking-[0.12em] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-40",
              active ? "bg-gold/20 text-gold-light" : "text-muted-foreground hover:text-cream"
            )}
          >
            <Icon aria-hidden className="size-3.5" />
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function DeviceToggle({
  device,
  onChange,
}: {
  device: Device;
  onChange: (device: Device) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Format d'aperçu"
      className="flex items-center gap-1 rounded-full border border-gold/20 bg-surface-2/70 p-1"
    >
      {(
        [
          { key: "desktop", icon: Monitor, label: "Aperçu bureau" },
          { key: "mobile", icon: Smartphone, label: "Aperçu mobile" },
        ] as const
      ).map(({ key, icon: Icon, label }) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          aria-pressed={device === key}
          aria-label={label}
          className={cn(
            "flex size-8 items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
            device === key ? "bg-gold/20 text-gold-light" : "text-muted-foreground hover:text-cream"
          )}
        >
          <Icon aria-hidden className="size-4" />
        </button>
      ))}
    </div>
  );
}

export function AiPreviewPanel({
  wedding,
  snapshot,
  previewVersion,
  className,
}: {
  wedding: WeddingDTO;
  snapshot: WeddingSnapshot;
  /** Version d'aperçu incrémentée à chaque snapshot SSE / refresh manuel. */
  previewVersion: number;
  className?: string;
}) {
  const canPreviewSite =
    wedding.status === "published" && !wedding.suspendedAt;

  const [mode, setMode] = React.useState<PreviewMode>(
    canPreviewSite ? "site" : "invitation"
  );
  const [device, setDevice] = React.useState<Device>("desktop");
  const [manualVersion, setManualVersion] = React.useState(0);

  // Si le mariage vient d'être publié, autorise le basculement vers "site".
  React.useEffect(() => {
    if (!canPreviewSite && mode === "site") setMode("invitation");
  }, [canPreviewSite, mode]);

  const effectiveVersion = `${previewVersion}-${manualVersion}`;

  const primary =
    snapshot.invitations.find((invitation) => invitation.isPrimary) ??
    snapshot.invitations[0] ??
    null;

  return (
    <section
      aria-label="Aperçu live"
      className={cn(
        "flex min-h-0 flex-col overflow-hidden rounded-2xl border border-gold/20 bg-surface/50 backdrop-blur-xl",
        className
      )}
    >
      {/* Barre d'outils */}
      <header className="flex flex-wrap items-center gap-2 border-b border-gold/15 px-4 py-3">
        <ModeToggle
          mode={mode}
          onChange={setMode}
          canPreviewSite={canPreviewSite}
        />
        <DeviceToggle device={device} onChange={setDevice} />
        <div className="ml-auto flex items-center gap-2">
          {canPreviewSite ? (
            <a
              href={`/m/${wedding.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Ouvrir le site public dans un nouvel onglet"
              className="flex size-8 items-center justify-center rounded-full border border-gold/20 text-muted-foreground outline-none transition-colors hover:border-gold/40 hover:text-gold-light focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <ExternalLink aria-hidden className="size-4" />
            </a>
          ) : null}
          <AeButton
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setManualVersion((v) => v + 1)}
            aria-label="Rafraîchir l'aperçu"
            title="Rafraîchir l'aperçu"
            className="size-8"
          >
            <RotateCw aria-hidden className="size-4" />
          </AeButton>
        </div>
      </header>

      {/* Scène de rendu */}
      <div className="scrollbar-thin relative min-h-0 flex-1 overflow-auto rounded-xl bg-[#080809] p-4">
        {/* Site public réel */}
        {mode === "site" && canPreviewSite ? (
          <iframe
            key={`site-${effectiveVersion}`}
            src={`/m/${wedding.slug}?studio=${effectiveVersion}`}
            title={`Aperçu du site public du mariage ${wedding.name}`}
            loading="lazy"
            className={cn(
              "mx-auto block h-full min-h-[560px] rounded-lg border border-gold/10 bg-[#0f0f11] shadow-[0_18px_60px_rgba(0,0,0,0.5)] transition-[width] duration-300",
              device === "mobile" ? "w-[400px] max-w-full" : "w-full"
            )}
          />
        ) : null}

        {/* Invitation principale (srcDoc sandboxé) */}
        {mode === "invitation" && primary ? (
          <iframe
            key={`invitation-${primary.id}-${primary.updatedAt}-${effectiveVersion}`}
            srcDoc={primary.htmlContent}
            title={`Aperçu de l'invitation ${primary.title} pour ${wedding.name}`}
            sandbox=""
            loading="lazy"
            className={cn(
              "mx-auto block h-full min-h-[560px] rounded-lg border border-gold/10 bg-[#0f0f11] shadow-[0_18px_60px_rgba(0,0,0,0.5)] transition-[width] duration-300",
              device === "mobile" ? "w-[400px] max-w-full" : "w-full"
            )}
          />
        ) : null}

        {/* Invitations : aucune version générée */}
        {mode === "invitation" && !primary ? (
          <div className="flex h-full min-h-[420px] items-center justify-center p-6">
            <div className="max-w-sm text-center">
              <span
                aria-hidden
                className="gold-ring mx-auto flex size-14 items-center justify-center rounded-full border border-gold/40 bg-gold/10"
              >
                <Wand2 className="size-6 text-gold-light" />
              </span>
              <p className="mt-4 font-display text-lg font-semibold text-cream">
                Aucune invitation pour l&apos;instant
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                Demandez à l&apos;agent : « Crée l&apos;invitation principale
                pour {wedding.name} » — l&apos;aperçu apparaîtra ici, en direct.
              </p>
            </div>
          </div>
        ) : null}

        {/* Site public non publié */}
        {mode === "site" && !canPreviewSite ? (
          <div className="flex h-full min-h-[420px] items-center justify-center p-6">
            <div className="max-w-sm text-center">
              <span
                aria-hidden
                className="gold-ring mx-auto flex size-14 items-center justify-center rounded-full border border-gold/40 bg-gold/10"
              >
                <Globe className="size-6 text-gold-light" />
              </span>
              <p className="mt-4 font-display text-lg font-semibold text-cream">
                Site public en préparation
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                Le site /m/{wedding.slug} n&apos;est pas encore visible.
                Publiez-le depuis l&apos;Espace Gestionnaire pour prévisualiser
                le rendu réel ici.
              </p>
              <div className="mt-4 flex items-center justify-center">
                <AeBadge variant="outline">
                  <Heart aria-hidden className="size-3" />
                  Statut : brouillon
                </AeBadge>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Note de fraîcheur */}
      <footer className="border-t border-gold/15 px-4 py-2.5">
        <p className="text-[10.5px] text-muted-foreground/70">
          L&apos;aperçu se rafraîchit automatiquement dès que l&apos;agent met
          à jour le thème, les textes ou l&apos;invitation.
        </p>
      </footer>
    </section>
  );
}
