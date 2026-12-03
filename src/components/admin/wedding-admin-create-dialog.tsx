"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";

import { useToast } from "@/hooks/use-toast";
import { adminCreateWeddingSchema, zodFieldErrors } from "@/lib/validators";
import type { AdminManagerInfo, AdminWeddingDTO } from "@/lib/types";
import { AeButton } from "@/components/ae/ae-button";
import { AeFieldHint, AeInput, AeLabel } from "@/components/ae/ae-input";
import { ManagerCredentialsPanel } from "@/components/admin/manager-credentials";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * AE WEDDINGS — Création d'un mariage + délégation du gestionnaire
 * (Back-office Super Admin)
 *
 * Flux en deux étapes :
 *  1. Formulaire (mariage + compte gestionnaire, mot de passe optionnel —
 *     généré côté serveur si vide).
 *  2. Écran d'identifiants : affichage UNE SEULE FOIS du mot de passe
 *     temporaire, avec copie en un clic.
 */

type FormValues = {
  name: string;
  date: string;
  location: string;
  managerEmail: string;
  managerName: string;
  managerPassword: string;
};

const EMPTY_VALUES: FormValues = {
  name: "",
  date: "",
  location: "",
  managerEmail: "",
  managerName: "",
  managerPassword: "",
};

export function WeddingAdminCreateDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (wedding: AdminWeddingDTO, manager: AdminManagerInfo) => void;
}) {
  const { toast } = useToast();

  const [values, setValues] = React.useState<FormValues>(EMPTY_VALUES);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [globalError, setGlobalError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  /** Étape 2 : identifiants retournés par l'API (affichés une seule fois). */
  const [result, setResult] = React.useState<{
    wedding: AdminWeddingDTO;
    manager: AdminManagerInfo;
  } | null>(null);

  function reset() {
    setValues(EMPTY_VALUES);
    setErrors({});
    setGlobalError(null);
    setResult(null);
  }

  function set(field: keyof FormValues, value: string) {
    setValues((v) => ({ ...v, [field]: value }));
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setGlobalError(null);
    setErrors({});

    const parsed = adminCreateWeddingSchema.safeParse({
      name: values.name,
      date: values.date || null,
      location: values.location || null,
      managerEmail: values.managerEmail,
      managerName: values.managerName || null,
      managerPassword: values.managerPassword || null,
    });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/weddings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = (await res.json().catch(() => null)) as
        | {
            wedding?: AdminWeddingDTO;
            manager?: AdminManagerInfo;
            error?: string;
            fieldErrors?: Record<string, string>;
          }
        | null;
      setSubmitting(false);

      if (!res.ok || !data?.wedding || !data?.manager) {
        setGlobalError(data?.error ?? "Création impossible. Réessayez.");
        if (data?.fieldErrors) setErrors(data.fieldErrors);
        return;
      }

      // Données à jour dès maintenant (la liste sous la modale se rafraîchit).
      onCreated(data.wedding, data.manager);
      setResult({ wedding: data.wedding, manager: data.manager });
      toast({
        title: "Mariage créé",
        description: `${data.wedding.name} a été confié à ${data.manager.email}.`,
      });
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
      <DialogContent className="glass max-h-[92vh] overflow-y-auto gap-0 rounded-3xl border-gold/30 bg-[#0b0b0d]/95 p-0 shadow-[0_24px_80px_rgba(0,0,0,0.7)] sm:max-w-md [&>button]:rounded-full [&>button]:border [&>button]:border-gold/30 [&>button]:bg-gold/10 [&>button]:text-gold-light">
        <span
          aria-hidden
          className="gold-hairline absolute inset-x-10 top-0 z-10"
        />
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute left-1/2 top-[-120px] h-[280px] w-[420px] -translate-x-1/2 rounded-full bg-gold/10 blur-[90px]" />
        </div>

        {result ? (
          /* ------------------- Étape 2 : identifiants ------------------- */
          <>
            <DialogHeader className="relative items-center gap-3 p-8 pb-0 text-center sm:text-center">
              <DialogTitle className="font-display text-2xl font-bold leading-snug text-cream">
                Gestionnaire délégué
              </DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                « {result.wedding.name} » est prêt. Transmettez ces
                identifiants au gestionnaire — ils ne seront plus affichés.
              </DialogDescription>
            </DialogHeader>
            <div className="relative flex flex-col gap-5 p-8 pt-6">
              <ManagerCredentialsPanel manager={result.manager} />
              <AeButton
                size="lg"
                className="w-full"
                onClick={() => {
                  onOpenChange(false);
                  reset();
                }}
              >
                Terminer
              </AeButton>
            </div>
          </>
        ) : (
          /* ------------------ Étape 1 : formulaire ---------------------- */
          <>
            <DialogHeader className="relative items-center gap-3 p-8 pb-0 text-center sm:text-center">
              <DialogTitle className="font-display text-2xl font-bold leading-snug text-cream">
                Nouveau mariage
              </DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                Créez le tenant puis déléguez sa gestion : le mariage démarre
                en brouillon, invisible du public jusqu&apos;à publication.
              </DialogDescription>
            </DialogHeader>

            <form
              onSubmit={onSubmit}
              className="relative flex flex-col gap-4 p-8 pt-6"
              noValidate
            >
              {globalError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
                >
                  {globalError}
                </div>
              ) : null}

              <div className="flex flex-col gap-2">
                <AeLabel htmlFor="admin-wedding-name">Noms des mariés</AeLabel>
                <AeInput
                  id="admin-wedding-name"
                  type="text"
                  placeholder="Marie & Jean"
                  value={values.name}
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={
                    errors.name ? "admin-wedding-name-error" : undefined
                  }
                  onChange={(e) => set("name", e.target.value)}
                />
                {errors.name ? (
                  <p
                    id="admin-wedding-name-error"
                    role="alert"
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.name}
                  </p>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <AeLabel htmlFor="admin-wedding-date">
                    Date (optionnel)
                  </AeLabel>
                  <AeInput
                    id="admin-wedding-date"
                    type="date"
                    className="[color-scheme:dark]"
                    value={values.date}
                    aria-invalid={Boolean(errors.date)}
                    aria-describedby={
                      errors.date ? "admin-wedding-date-error" : undefined
                    }
                    onChange={(e) => set("date", e.target.value)}
                  />
                  {errors.date ? (
                    <p
                      id="admin-wedding-date-error"
                      role="alert"
                      className="text-xs font-medium text-destructive"
                    >
                      {errors.date}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-col gap-2">
                  <AeLabel htmlFor="admin-wedding-location">
                    Lieu (optionnel)
                  </AeLabel>
                  <AeInput
                    id="admin-wedding-location"
                    type="text"
                    placeholder="Kinshasa, RDC"
                    value={values.location}
                    aria-invalid={Boolean(errors.location)}
                    onChange={(e) => set("location", e.target.value)}
                  />
                </div>
              </div>

              <div
                aria-hidden
                className="gold-hairline my-1 opacity-40"
              />

              <p className="font-ui text-[10px] font-semibold uppercase tracking-[0.24em] text-gold-light">
                Gestionnaire délégué
              </p>

              <div className="flex flex-col gap-2">
                <AeLabel htmlFor="admin-manager-email">
                  Email du gestionnaire
                </AeLabel>
                <AeInput
                  id="admin-manager-email"
                  type="email"
                  autoComplete="off"
                  placeholder="gestionnaire@exemple.com"
                  value={values.managerEmail}
                  aria-invalid={Boolean(errors.managerEmail)}
                  aria-describedby={
                    errors.managerEmail
                      ? "admin-manager-email-error"
                      : undefined
                  }
                  onChange={(e) => set("managerEmail", e.target.value)}
                />
                {errors.managerEmail ? (
                  <p
                    id="admin-manager-email-error"
                    role="alert"
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.managerEmail}
                  </p>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <AeLabel htmlFor="admin-manager-name">
                    Nom (optionnel)
                  </AeLabel>
                  <AeInput
                    id="admin-manager-name"
                    type="text"
                    placeholder="Prénom Nom"
                    value={values.managerName}
                    aria-invalid={Boolean(errors.managerName)}
                    onChange={(e) => set("managerName", e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <AeLabel htmlFor="admin-manager-password">
                    Mot de passe (optionnel)
                  </AeLabel>
                  <AeInput
                    id="admin-manager-password"
                    type="text"
                    autoComplete="off"
                    placeholder="Généré si vide"
                    value={values.managerPassword}
                    aria-invalid={Boolean(errors.managerPassword)}
                    onChange={(e) => set("managerPassword", e.target.value)}
                  />
                </div>
              </div>

              <AeFieldHint>
                Compte existant ? Il est réutilisé et promu gestionnaire —
                aucun mot de passe n&apos;est modifié.
              </AeFieldHint>

              <AeButton
                type="submit"
                size="lg"
                className="mt-2 w-full"
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <Loader2 aria-hidden className="animate-spin" />
                    Création…
                  </>
                ) : (
                  "Créer et déléguer"
                )}
              </AeButton>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
