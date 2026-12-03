"use client";

import * as React from "react";
import {
  CalendarCheck,
  CheckCircle2,
  CircleDashed,
  Copy,
  ExternalLink,
  Images,
  LayoutList,
  Loader2,
  MessageCircle,
  Rocket,
  Undo2,
} from "lucide-react";

import type { PublishResponse, WeddingDTO } from "@/lib/types";
import { useToast } from "@/hooks/use-toast";
import { AeBadge } from "@/components/ae/ae-badge";
import { AeButton } from "@/components/ae/ae-button";
import { AeCard, AeCardContent, AeCardDescription, AeCardHeader, AeCardTitle } from "@/components/ae/ae-card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * AE WEDDINGS — Onglet Publication de l'Espace Gestionnaire
 *
 * Bouton Publier / Dépublier avec checklist de préparation (non bloquante :
 * le serveur n'exige que le nom, existant par construction) — photo de
 * couverture, programme, WhatsApp, date, lieu. Affiche l'URL publique
 * /m/{slug} avec copie dans le presse-papiers.
 *
 * Rappel de la matrice RLS : publier = owner | planner (+ bypass super_admin).
 * Un site suspendu par le Super Admin reste inaccessible même publié.
 */

type PublishPanelProps = {
  wedding: WeddingDTO;
  mediaCount: number;
  programCount: number;
  canWrite: boolean;
  onWeddingChange: (wedding: WeddingDTO) => void;
};

type ChecklistItem = {
  id: string;
  label: string;
  hint: string;
  done: boolean;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
};

export function PublishPanel({
  wedding,
  mediaCount,
  programCount,
  canWrite,
  onWeddingChange,
}: PublishPanelProps) {
  const { toast } = useToast();
  const [pendingAction, setPendingAction] = React.useState<"publish" | "unpublish" | null>(
    null
  );
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [action, setAction] = React.useState<"publish" | "unpublish">("publish");

  const isPublished = wedding.status === "published";
  const isSuspended = wedding.suspendedAt !== null;

  const checklist: ChecklistItem[] = [
    {
      id: "cover",
      label: "Photo de couverture du hero",
      hint: "Onglet Galerie — la première image uploadée devient la couverture.",
      done: wedding.coverMediaId !== null && mediaCount > 0,
      icon: Images,
    },
    {
      id: "program",
      label: "Programme de la journée",
      hint: "Onglet Programme — au moins un événement (cérémonie, réception...).",
      done: programCount > 0,
      icon: LayoutList,
    },
    {
      id: "date",
      label: "Date du mariage",
      hint: "Onglet Paramètres — alimente le compte à rebours du hero.",
      done: wedding.date !== null,
      icon: CalendarCheck,
    },
    {
      id: "venue",
      label: "Lieu de réception",
      hint: "Onglet Paramètres — nom de la salle et/ou adresse complète.",
      done: Boolean(wedding.venueName || wedding.location),
      icon: CheckCircle2,
    },
    {
      id: "whatsapp",
      label: "Contact WhatsApp",
      hint: "Onglet Paramètres — bouton flottant de confirmation des invités.",
      done: Boolean(wedding.whatsappContact),
      icon: MessageCircle,
    },
  ];

  const readyCount = checklist.filter((item) => item.done).length;

  function requestToggle(next: "publish" | "unpublish") {
    setAction(next);
    setConfirmOpen(true);
  }

  async function toggle() {
    if (!canWrite || pendingAction) return;
    setPendingAction(action);
    try {
      const res = await fetch(`/api/weddings/${wedding.id}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json().catch(() => null)) as
        | (PublishResponse & { error?: string })
        | null;

      if (!res.ok || !data?.wedding) {
        throw new Error(data?.error ?? "Action impossible.");
      }

      onWeddingChange(data.wedding);
      toast({
        title: data.published ? "Site publié" : "Site dépublié",
        description: data.published
          ? `Vos invités accèdent désormais au site : ${data.publicUrl}`
          : "Le site public affiche 404 tant qu'il n'est pas republié.",
      });
      setConfirmOpen(false);
    } catch (error) {
      toast({
        title: "Échec",
        description: error instanceof Error ? error.message : "Une erreur est survenue.",
        variant: "destructive",
      });
    } finally {
      setPendingAction(null);
    }
  }

  async function handleCopyLink() {
    const url = `/m/${wedding.slug}`;
    try {
      await navigator.clipboard.writeText(
        typeof window !== "undefined" ? `${window.location.origin}${url}` : url
      );
      toast({
        title: "Lien copié",
        description: "Collez-le dans un message WhatsApp, un email ou une carte.",
      });
    } catch {
      toast({
        title: "Copie impossible",
        description: `Copiez manuellement : ${url}`,
        variant: "destructive",
      });
    }
  }

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      {/* Checklist de préparation */}
      <AeCard variant="glass" className="flex-1">
        <AeCardHeader>
          <AeCardTitle className="flex items-center gap-2.5">
            <Rocket aria-hidden className="size-4 text-gold" />
            Avant de publier
          </AeCardTitle>
          <AeCardDescription>
            {readyCount}/{checklist.length} éléments prêts. La publication reste
            possible sans checklist complète — les invités verront simplement un
            site partiel.
          </AeCardDescription>
        </AeCardHeader>
        <AeCardContent>
          <ul className="flex flex-col gap-2.5">
            {checklist.map((item) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.id}
                  className="flex items-start gap-3 rounded-xl border border-gold/10 bg-surface-2/50 p-3.5"
                >
                  <span
                    aria-hidden
                    className={
                      item.done
                        ? "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-gold/50 bg-gold/15 text-gold-light"
                        : "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-muted-foreground"
                    }
                  >
                    {item.done ? <CheckCircle2 className="size-3.5" /> : <CircleDashed className="size-3.5" />}
                  </span>
                  <div className="min-w-0">
                    <p
                      className={
                        item.done
                          ? "text-sm font-medium text-cream"
                          : "text-sm font-medium text-muted-foreground"
                      }
                    >
                      {item.label}
                    </p>
                    <p className="mt-0.5 flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground/80">
                      <Icon aria-hidden className="mt-0.5 size-3 shrink-0 text-gold/60" />
                      {item.hint}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </AeCardContent>
      </AeCard>

      {/* Action de publication */}
      <AeCard variant="glass" className="w-full lg:max-w-sm">
        <AeCardHeader>
          <AeCardTitle className="flex items-center gap-2.5">
            <ExternalLink aria-hidden className="size-4 text-gold" />
            Site public
          </AeCardTitle>
          <AeCardDescription>
            Adresse de vos invités — aucune connexion requise pour consulter.
          </AeCardDescription>
        </AeCardHeader>
        <AeCardContent className="flex flex-col gap-5">
          <code className="block break-all rounded-xl border border-gold/25 bg-surface px-4 py-3 font-ui text-sm text-gold-light">
            /m/{wedding.slug}
          </code>

          <div className="flex flex-wrap items-center gap-2">
            <AeButton variant="outline" size="sm" onClick={handleCopyLink}>
              <Copy aria-hidden />
              Copier le lien
            </AeButton>
            {isPublished && !isSuspended ? (
              <AeButton variant="dark" size="sm" asChild>
                <a href={`/m/${wedding.slug}`} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden />
                  Voir le site
                </a>
              </AeButton>
            ) : null}
          </div>

          {isSuspended ? (
            <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs leading-relaxed text-foreground">
              Site suspendu par l&apos;administration : il reste inaccessible
              pour les invités même s&apos;il est marqué « publié ». Seul le
              Super Admin peut le réactiver.
            </p>
          ) : null}

          {canWrite ? (
            isPublished ? (
              <AeButton
                variant="outline"
                onClick={() => requestToggle("unpublish")}
                disabled={pendingAction !== null}
              >
                {pendingAction === "unpublish" ? (
                  <Loader2 aria-hidden className="animate-spin" />
                ) : (
                  <Undo2 aria-hidden />
                )}
                Dépublier le site
              </AeButton>
            ) : (
              <AeButton onClick={() => requestToggle("publish")} disabled={pendingAction !== null}>
                {pendingAction === "publish" ? (
                  <Loader2 aria-hidden className="animate-spin" />
                ) : (
                  <Rocket aria-hidden />
                )}
                Publier le site
              </AeButton>
            )
          ) : (
            <p className="text-xs text-muted-foreground">
              Lecture seule : la publication est réservée au gestionnaire du mariage.
            </p>
          )}

          <div className="border-t border-gold/10 pt-4">
            <AeBadge variant={isPublished && !isSuspended ? "solid" : "outline"}>
              {isSuspended
                ? "Suspendu — 404 pour les invités"
                : isPublished
                  ? "En ligne — visible par vos invités"
                  : "Brouillon — 404 pour les invités"}
            </AeBadge>
          </div>
        </AeCardContent>
      </AeCard>

      {/* Confirmation */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-cream">
              {action === "publish" ? "Publier le site public ?" : "Dépublier le site public ?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {action === "publish" ? (
                <>
                  Le site <span className="font-semibold text-foreground">/m/{wedding.slug}</span>{" "}
                  deviendra accessible à quiconque possède le lien : photos,
                  programme, lieu et bouton WhatsApp. Un mariage brouillon ou
                  suspendu n&apos;est jamais visible (404).
                </>
              ) : (
                <>
                  Le site retournera en brouillon : les invités recevront une
                  page 404 jusqu&apos;à la prochaine publication. Aucune donnée
                  n&apos;est supprimée.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pendingAction !== null}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void toggle();
              }}
              disabled={pendingAction !== null}
            >
              {pendingAction ? (
                <Loader2 aria-hidden className="animate-spin" />
              ) : (
                <Rocket aria-hidden />
              )}
              {action === "publish" ? "Publier" : "Dépublier"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
