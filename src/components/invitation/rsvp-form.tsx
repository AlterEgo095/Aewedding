"use client";

import * as React from "react";
import { CheckCircle2, HelpCircle, PartyPopper, XCircle } from "lucide-react";

import type { PortalGuestDTO } from "@/lib/types";
import { useToast } from "@/hooks/use-toast";
import { AeBadge } from "@/components/ae/ae-badge";
import { AeButton } from "@/components/ae/ae-button";
import { AeLabel, AeTextarea } from "@/components/ae/ae-input";
import { AeCard, AeCardContent, AeCardDescription, AeCardHeader, AeCardTitle } from "@/components/ae/ae-card";
import { RSVP_STATUS_META } from "@/lib/rsvp";
import { cn } from "@/lib/utils";

/**
 * AE WEDDINGS — Formulaire RSVP du portail invité
 *
 * Sans compte : la paire (slug, token) présente dans l'URL autorise la
 * réponse. Statuts proposés : confirmé / peut-être / décliné + message
 * libre (régimes alimentaires, mots pour les mariés).
 *
 * La réponse est enregistrée via POST /api/m/[slug]/invitation/[token]/rsvp
 * puis diffusée en temps réel au dashboard des organisateurs. Le statut
 * local est aussi resynchronisé si l'invité répond depuis un autre onglet.
 */

type RsvpFormProps = {
  slug: string;
  token: string;
  weddingName: string;
  guest: PortalGuestDTO;
  onGuestUpdated: (guest: PortalGuestDTO) => void;
};

const OPTIONS = [
  {
    value: "confirmed",
    label: "Oui, avec joie !",
    hint: "Je serai présent(e)",
    icon: PartyPopper,
  },
  {
    value: "maybe",
    label: "Peut-être",
    hint: "Je confirme dès que possible",
    icon: HelpCircle,
  },
  {
    value: "declined",
    label: "Avec regret, non",
    hint: "Je ne pourrai pas venir",
    icon: XCircle,
  },
] as const;

/** Variante de badge par statut (cohérente avec le dashboard). */
const STATUS_BADGE_VARIANT: Record<
  PortalGuestDTO["rsvpStatus"],
  "gold" | "solid" | "outline" | "muted"
> = {
  pending: "outline",
  confirmed: "solid",
  maybe: "gold",
  declined: "muted",
};

export function RsvpForm({
  slug,
  token,
  weddingName,
  guest,
  onGuestUpdated,
}: RsvpFormProps) {
  const { toast } = useToast();
  const [status, setStatus] = React.useState<PortalGuestDTO["rsvpStatus"]>(guest.rsvpStatus);
  const [dietary, setDietary] = React.useState(guest.dietaryReqs ?? "");
  const [submitting, setSubmitting] = React.useState(false);
  const [justAnswered, setJustAnswered] = React.useState(false);

  // Resynchronisation si la réponse vient d'un autre onglet/appareil.
  React.useEffect(() => {
    setStatus(guest.rsvpStatus);
    setDietary(guest.dietaryReqs ?? "");
    if (guest.rsvpStatus !== "pending") setJustAnswered(true);
  }, [guest.rsvpStatus, guest.dietaryReqs]);

  const answered = guest.rsvpStatus !== "pending";

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || status === "pending") return;

    setSubmitting(true);
    try {
      const res = await fetch(`/api/m/${slug}/invitation/${token}/rsvp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rsvpStatus: status, dietaryReqs: dietary }),
      });
      const data = (await res.json().catch(() => null)) as
        | { guest?: PortalGuestDTO; error?: string }
        | null;

      if (!res.ok || !data?.guest) {
        throw new Error(data?.error ?? "Impossible d'enregistrer votre réponse.");
      }

      onGuestUpdated(data.guest);
      setJustAnswered(true);
      toast({
        title: "Réponse enregistrée",
        description:
          status === "confirmed"
            ? `Merci ! Votre présence à « ${weddingName} » est confirmée.`
            : "Les mariés ont été prévenus. Merci pour votre réponse.",
      });
    } catch (error) {
      toast({
        title: "Envoi impossible",
        description:
          error instanceof Error
            ? error.message
            : "Vérifiez votre connexion et réessayez.",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const meta = RSVP_STATUS_META[guest.rsvpStatus];

  return (
    <AeCard variant="glass" id="rsvp" className="scroll-mt-24">
      <AeCardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1.5">
            <p className="font-ui text-[11px] font-semibold uppercase tracking-[0.28em] text-gold/80">
              Répondez-nous
            </p>
            <AeCardTitle className="font-display text-2xl text-cream">
              Serez-vous des nôtres ?
            </AeCardTitle>
            <AeCardDescription>
              Votre réponse arrive en direct aux organisateurs de « {weddingName} ».
            </AeCardDescription>
          </div>
          {answered && meta ? (
            <AeBadge variant={STATUS_BADGE_VARIANT[guest.rsvpStatus]}>
              <CheckCircle2 aria-hidden />
              {meta.label}
            </AeBadge>
          ) : null}
        </div>
      </AeCardHeader>

      <AeCardContent>
        {justAnswered ? (
          <p
            role="status"
            className="mb-5 flex items-center gap-2 rounded-lg border border-gold/25 bg-gold/10 px-4 py-3 text-sm text-gold-light"
          >
            <CheckCircle2 aria-hidden className="size-4 shrink-0 text-gold" />
            Votre réponse est bien enregistrée — vous pouvez la modifier ci-dessous à tout moment.
          </p>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Choix du statut — radiogroup accessible */}
          <div
            role="radiogroup"
            aria-label="Votre réponse au RSVP"
            className="grid gap-3 sm:grid-cols-3"
          >
            {OPTIONS.map((option) => {
              const Icon = option.icon;
              const selected = status === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setStatus(option.value)}
                  className={cn(
                    "group flex flex-col items-center gap-2 rounded-xl border px-4 py-5 text-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-gold/40 motion-reduce:transition-none",
                    selected
                      ? "border-gold bg-gold/12 shadow-[0_0_36px_rgba(212,175,55,0.16)]"
                      : "border-gold/20 bg-surface/60 hover:border-gold/45 hover:bg-surface-2"
                  )}
                >
                  <Icon
                    aria-hidden
                    className={cn(
                      "size-5 transition-colors",
                      selected ? "text-gold" : "text-muted-foreground group-hover:text-gold/80"
                    )}
                  />
                  <span
                    className={cn(
                      "font-ui text-[12px] font-semibold uppercase tracking-[0.12em]",
                      selected ? "text-cream" : "text-muted-foreground"
                    )}
                  >
                    {option.label}
                  </span>
                  <span className="text-[11px] text-muted-foreground/70">
                    {option.hint}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Message libre */}
          <div className="space-y-2">
            <AeLabel htmlFor="rsvp-dietary">
              Régimes alimentaires, allergies ou mot pour les mariés
            </AeLabel>
            <AeTextarea
              id="rsvp-dietary"
              value={dietary}
              onChange={(e) => setDietary(e.target.value)}
              maxLength={400}
              placeholder="Ex. : végétarien, allergie aux fruits à coque… Félicitations !"
              aria-describedby="rsvp-dietary-hint"
            />
            <p id="rsvp-dietary-hint" className="text-xs text-muted-foreground/70">
              Facultatif — transmis aux organisateurs pour l&apos;organisation du repas.
            </p>
          </div>

          <div className="flex flex-col items-center gap-3">
            <AeButton
              type="submit"
              variant="primary"
              size="lg"
              className="w-full sm:w-auto sm:min-w-[260px]"
              disabled={submitting || status === "pending"}
            >
              {submitting ? "Envoi en cours…" : answered ? "Mettre à jour ma réponse" : "Envoyer ma réponse"}
            </AeButton>
            {status === "pending" ? (
              <p className="text-xs text-muted-foreground/70">
                Choisissez une option ci-dessus pour envoyer votre réponse.
              </p>
            ) : null}
          </div>
        </form>
      </AeCardContent>
    </AeCard>
  );
}
