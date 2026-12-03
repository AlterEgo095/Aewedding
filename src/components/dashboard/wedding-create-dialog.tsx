"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { useToast } from "@/hooks/use-toast";
import { createWeddingSchema, zodFieldErrors } from "@/lib/validators";
import { AeButton } from "@/components/ae/ae-button";
import { AeFieldHint, AeInput, AeLabel } from "@/components/ae/ae-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * AE WEDDINGS — Création d'un mariage (nouveau tenant)
 *
 * Accessible depuis le sidebar et la page d'accueil du dashboard.
 * À la réussite : navigation directe vers l'espace de travail du mariage.
 */

export function WeddingCreateDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { toast } = useToast();

  const [values, setValues] = React.useState({
    name: "",
    date: "",
    location: "",
  });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [globalError, setGlobalError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  function reset() {
    setValues({ name: "", date: "", location: "" });
    setErrors({});
    setGlobalError(null);
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setGlobalError(null);
    setErrors({});

    const parsed = createWeddingSchema.safeParse({
      name: values.name,
      date: values.date || null,
      location: values.location || null,
    });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/weddings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = (await res.json().catch(() => null)) as
        | { wedding?: { id: string }; error?: string; fieldErrors?: Record<string, string> }
        | null;
      setSubmitting(false);

      if (!res.ok || !data?.wedding) {
        setGlobalError(data?.error ?? "Création impossible. Réessayez.");
        if (data?.fieldErrors) setErrors(data.fieldErrors);
        return;
      }

      onOpenChange(false);
      reset();
      toast({
        title: "Mariage créé",
        description: `${values.name} est prêt. Bienvenue dans l'espace de travail.`,
      });
      router.refresh();
      router.push(`/dashboard/${data.wedding.id}`);
    } catch {
      setSubmitting(false);
      setGlobalError("Connexion impossible. Vérifiez votre réseau.");
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <DialogContent className="glass gap-0 overflow-hidden rounded-3xl border-gold/30 bg-[#0b0b0d]/95 p-0 shadow-[0_24px_80px_rgba(0,0,0,0.7)] sm:max-w-md [&>button]:rounded-full [&>button]:border [&>button]:border-gold/30 [&>button]:bg-gold/10 [&>button]:text-gold-light">
        <span aria-hidden className="gold-hairline absolute inset-x-10 top-0 z-10" />
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute left-1/2 top-[-120px] h-[280px] w-[420px] -translate-x-1/2 rounded-full bg-gold/10 blur-[90px]" />
        </div>

        <DialogHeader className="relative items-center gap-3 p-8 pb-0 text-center sm:text-center">
          <DialogTitle className="font-display text-2xl font-bold leading-snug text-cream">
            Nouveau mariage
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            Créez un espace dédié : thème, invitations, invités et RSVP
            resteront strictement isolés dans cet espace.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="relative flex flex-col gap-4 p-8 pt-6" noValidate>
          {globalError ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
            >
              {globalError}
            </div>
          ) : null}

          <div className="flex flex-col gap-2">
            <AeLabel htmlFor="wedding-name">Noms des mariés</AeLabel>
            <AeInput
              id="wedding-name"
              name="name"
              type="text"
              placeholder="Jeanne & Laurent"
              value={values.name}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? "wedding-name-error" : undefined}
              onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))}
            />
            {errors.name ? (
              <p id="wedding-name-error" role="alert" className="text-xs font-medium text-destructive">
                {errors.name}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <AeLabel htmlFor="wedding-date">Date (optionnel)</AeLabel>
              <AeInput
                id="wedding-date"
                name="date"
                type="date"
                className="[color-scheme:dark]"
                value={values.date}
                aria-invalid={Boolean(errors.date)}
                aria-describedby={errors.date ? "wedding-date-error" : undefined}
                onChange={(e) => setValues((v) => ({ ...v, date: e.target.value }))}
              />
              {errors.date ? (
                <p id="wedding-date-error" role="alert" className="text-xs font-medium text-destructive">
                  {errors.date}
                </p>
              ) : null}
            </div>
            <div className="flex flex-col gap-2">
              <AeLabel htmlFor="wedding-location">Lieu (optionnel)</AeLabel>
              <AeInput
                id="wedding-location"
                name="location"
                type="text"
                placeholder="Paris, France"
                value={values.location}
                aria-invalid={Boolean(errors.location)}
                onChange={(e) => setValues((v) => ({ ...v, location: e.target.value }))}
              />
            </div>
          </div>

          <AeFieldHint>
            Vous pourrez confier tous les détails (thème, invitation, liste
            d&apos;invités) à l&apos;agent IA ensuite.
          </AeFieldHint>

          <AeButton type="submit" size="lg" className="mt-2 w-full" disabled={submitting}>
            {submitting ? (
              <>
                <Loader2 aria-hidden className="animate-spin" />
                Création…
              </>
            ) : (
              "Créer le mariage"
            )}
          </AeButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
