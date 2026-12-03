"use client";

import * as React from "react";
import {
  Copy,
  Loader2,
  MailCheck,
  UserPlus,
  Users,
} from "lucide-react";

import type { GuestDTO, WeddingDTO } from "@/lib/types";
import { useToast } from "@/hooks/use-toast";
import { AeBadge } from "@/components/ae/ae-badge";
import { AeButton } from "@/components/ae/ae-button";
import { AeTextarea } from "@/components/ae/ae-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * AE WEDDINGS — Panneau des invités
 *
 * Statistiques RSVP, liste scrollable avec lien personnel copiable
 * (portail invité par token, actif en Phase 4) et ajout manuel en masse
 * ("Nom, email" par ligne) en complément de l'outil IA addGuestsBulk.
 */

const RSVP_META: Record<GuestDTO["rsvpStatus"], { label: string; variant: "gold" | "solid" | "outline" | "muted" }> = {
  pending: { label: "En attente", variant: "outline" },
  confirmed: { label: "Confirmé", variant: "solid" },
  maybe: { label: "Peut-être", variant: "gold" },
  declined: { label: "Décliné", variant: "muted" },
};

/** Analyse un bloc texte "Nom, email" (une ligne = un invité). */
function parseGuestLines(text: string): { name: string; email?: string }[] {
  const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [namePart, ...rest] = line.split(/[,;\t]/);
      const name = (namePart ?? "").trim();
      const emailCandidate = rest.join(" ").trim();
      return {
        name,
        email: EMAIL_RE.test(emailCandidate) ? emailCandidate : undefined,
      };
    })
    .filter((guest) => guest.name.length > 0);
}

export function GuestsPanel({
  wedding,
  guests,
  onGuestsChange,
}: {
  wedding: WeddingDTO;
  guests: GuestDTO[];
  onGuestsChange: (guests: GuestDTO[]) => void;
}) {
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [bulkText, setBulkText] = React.useState("");
  const [bulkError, setBulkError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const stats = React.useMemo(() => {
    const confirmed = guests.filter((g) => g.rsvpStatus === "confirmed").length;
    const pending = guests.filter((g) => g.rsvpStatus === "pending").length;
    const declined = guests.filter((g) => g.rsvpStatus === "declined").length;
    const emailed = guests.filter((g) => g.emailSentAt).length;
    return { confirmed, pending, declined, emailed };
  }, [guests]);

  async function copyInviteLink(guest: GuestDTO) {
    const url = `${window.location.origin}/m/${wedding.slug}/invitation/${guest.guestToken}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({
        title: "Lien copié",
        description: `Lien d'invitation personnel de ${guest.name}. Envoi par email ou SMS recommandé.`,
      });
    } catch {
      toast({
        title: "Copie impossible",
        description: "Votre navigateur a refusé l'accès au presse-papiers.",
        variant: "destructive",
      });
    }
  }

  async function submitBulk(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBulkError(null);

    const parsed = parseGuestLines(bulkText);
    if (parsed.length === 0) {
      setBulkError("Ajoutez au moins une ligne : « Nom » ou « Nom, email ».");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/weddings/${wedding.id}/guests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guests: parsed }),
      });
      const data = (await res.json().catch(() => null)) as
        | { guests?: GuestDTO[]; error?: string }
        | null;
      setSubmitting(false);

      if (!res.ok || !data?.guests) {
        setBulkError(data?.error ?? "Ajout impossible. Réessayez.");
        return;
      }

      onGuestsChange(data.guests);
      setDialogOpen(false);
      setBulkText("");
      toast({
        title: "Invités ajoutés",
        description: `${parsed.length} invité(s) rejoint le mariage. Chacun dispose d'un lien RSVP unique.`,
      });
    } catch {
      setSubmitting(false);
      setBulkError("Connexion impossible. Vérifiez votre réseau.");
    }
  }

  return (
    <div className="flex h-full min-h-[420px] flex-col gap-4 px-1">
      {/* Statistiques */}
      <div className="flex flex-wrap items-center gap-2">
        <AeBadge variant="gold">
          <Users aria-hidden />
          {guests.length} invité{guests.length > 1 ? "s" : ""}
        </AeBadge>
        <AeBadge variant="solid">{stats.confirmed} confirmé{stats.confirmed > 1 ? "s" : ""}</AeBadge>
        <AeBadge variant="outline">{stats.pending} en attente</AeBadge>
        {stats.declined > 0 ? (
          <AeBadge variant="muted">{stats.declined} décliné{stats.declined > 1 ? "s" : ""}</AeBadge>
        ) : null}
        {stats.emailed > 0 ? (
          <AeBadge variant="outline">
            <MailCheck aria-hidden />
            {stats.emailed} email(s) envoyé(s)
          </AeBadge>
        ) : null}

        <AeButton
          variant="outline"
          size="sm"
          className="ml-auto"
          onClick={() => setDialogOpen(true)}
        >
          <UserPlus aria-hidden />
          Ajouter
        </AeButton>
      </div>

      {/* Liste */}
      {guests.length === 0 ? (
        <div className="flex min-h-[280px] flex-1 items-center justify-center rounded-xl border border-dashed border-gold/25 bg-gold/[0.03] p-8 text-center">
          <div className="max-w-xs">
            <Users aria-hidden className="mx-auto size-7 text-gold" />
            <p className="mt-3 font-display text-base font-semibold text-cream">
              Aucun invité enregistré
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
              Confiez une liste à l&apos;agent IA (« Ajoute Jeanne, Laurent,
              Camille… ») ou ajoutez-les manuellement.
            </p>
          </div>
        </div>
      ) : (
        <ul
          aria-label="Liste des invités"
          className="scrollbar-thin min-h-0 flex-1 space-y-2.5 overflow-y-auto rounded-xl border border-gold/15 bg-surface-2/40 p-3"
        >
          {guests.map((guest) => {
            const rsvp = RSVP_META[guest.rsvpStatus];
            return (
              <li
                key={guest.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-gold/10 bg-surface/70 px-3.5 py-2.5"
              >
                <span
                  aria-hidden
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gold/25 bg-gold/10 text-[11px] font-semibold text-gold-light"
                >
                  {guest.name.slice(0, 2).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-cream">
                    {guest.name}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {guest.email ?? "Sans email"}
                    {guest.emailSentAt
                      ? ` · email envoyé le ${new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(new Date(guest.emailSentAt))}`
                      : ""}
                  </span>
                </span>
                <AeBadge variant={rsvp.variant} className="shrink-0">
                  {rsvp.label}
                </AeBadge>
                <button
                  type="button"
                  onClick={() => copyInviteLink(guest)}
                  aria-label={`Copier le lien RSVP personnel de ${guest.name}`}
                  title="Copier le lien RSVP personnel"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-gold/10 hover:text-gold-light focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <Copy aria-hidden className="size-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {/* Ajout en masse */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(next) => {
          setDialogOpen(next);
          if (!next) {
            setBulkText("");
            setBulkError(null);
          }
        }}
      >
        <DialogContent className="glass gap-0 overflow-hidden rounded-3xl border-gold/30 bg-[#0b0b0d]/95 p-0 shadow-[0_24px_80px_rgba(0,0,0,0.7)] sm:max-w-md [&>button]:rounded-full [&>button]:border [&>button]:border-gold/30 [&>button]:bg-gold/10 [&>button]:text-gold-light">
          <span aria-hidden className="gold-hairline absolute inset-x-10 top-0 z-10" />
          <DialogHeader className="relative items-center gap-3 p-8 pb-0 text-center">
            <DialogTitle className="font-display text-2xl font-bold leading-snug text-cream">
              Ajouter des invités
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              Une ligne par invité, au format « Nom, email » (email
              optionnel). Maximum 50 par envoi.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitBulk} className="relative flex flex-col gap-4 p-8 pt-6" noValidate>
            {bulkError ? (
              <div
                role="alert"
                className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
              >
                {bulkError}
              </div>
            ) : null}
            <AeTextarea
              aria-label="Liste d'invités"
              placeholder={"Jeanne Dupont, jeanne@exemple.com\nLaurent Martin\nCamille Roy, camille@exemple.com"}
              value={bulkText}
              rows={6}
              className="min-h-[140px] resize-none"
              onChange={(e) => setBulkText(e.target.value)}
            />
            <AeButton type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 aria-hidden className="animate-spin" />
                  Ajout…
                </>
              ) : (
                "Ajouter les invités"
              )}
            </AeButton>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
