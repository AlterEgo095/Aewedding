"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";

import { adminAssignManagerSchema, zodFieldErrors } from "@/lib/validators";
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
 * AE WEDDINGS — (Ré)assignation du gestionnaire d'un mariage existant
 * (Back-office Super Admin)
 *
 * Remplace le gestionnaire actuel : l'ancien propriétaire est révoqué dans
 * la même transaction, le nouveau reçoit le rôle "owner". Si un compte est
 * créé, ses identifiants temporaires sont affichés une seule fois.
 */

type FormValues = {
  managerEmail: string;
  managerName: string;
  managerPassword: string;
};

const EMPTY_VALUES: FormValues = {
  managerEmail: "",
  managerName: "",
  managerPassword: "",
};

export function ManagerAssignDialog({
  wedding,
  open,
  onOpenChange,
  onDone,
}: {
  wedding: AdminWeddingDTO | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (wedding: AdminWeddingDTO, manager: AdminManagerInfo) => void;
}) {
  const [values, setValues] = React.useState<FormValues>(EMPTY_VALUES);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [globalError, setGlobalError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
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
    if (!wedding) return;
    setGlobalError(null);
    setErrors({});

    const parsed = adminAssignManagerSchema.safeParse({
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
      const res = await fetch(
        `/api/admin/weddings/${wedding.id}/manager`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.data),
        }
      );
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
        setGlobalError(data?.error ?? "Assignation impossible. Réessayez.");
        if (data?.fieldErrors) setErrors(data.fieldErrors);
        return;
      }

      onDone(data.wedding, data.manager);
      setResult({ wedding: data.wedding, manager: data.manager });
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

        {result ? (
          /* --------------- Étape 2 : identifiants ---------------- */
          <>
            <DialogHeader className="relative items-center gap-3 p-8 pb-0 text-center sm:text-center">
              <DialogTitle className="font-display text-2xl font-bold leading-snug text-cream">
                Gestionnaire mis à jour
              </DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                « {result.wedding.name} » est désormais sous la responsabilité
                de {result.manager.email}.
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
          /* --------------- Étape 1 : formulaire ------------------ */
          <>
            <DialogHeader className="relative items-center gap-3 p-8 pb-0 text-center sm:text-center">
              <DialogTitle className="font-display text-2xl font-bold leading-snug text-cream">
                Changer de gestionnaire
              </DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                {wedding
                  ? `Le gestionnaire actuel de « ${wedding.name} » perdra immédiatement l'accès à cet espace.`
                  : "L'ancien gestionnaire perdra immédiatement l'accès."}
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
                <AeLabel htmlFor="assign-manager-email">
                  Email du nouveau gestionnaire
                </AeLabel>
                <AeInput
                  id="assign-manager-email"
                  type="email"
                  autoComplete="off"
                  placeholder="gestionnaire@exemple.com"
                  value={values.managerEmail}
                  aria-invalid={Boolean(errors.managerEmail)}
                  aria-describedby={
                    errors.managerEmail
                      ? "assign-manager-email-error"
                      : undefined
                  }
                  onChange={(e) => set("managerEmail", e.target.value)}
                />
                {errors.managerEmail ? (
                  <p
                    id="assign-manager-email-error"
                    role="alert"
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.managerEmail}
                  </p>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <AeLabel htmlFor="assign-manager-name">
                    Nom (optionnel)
                  </AeLabel>
                  <AeInput
                    id="assign-manager-name"
                    type="text"
                    placeholder="Prénom Nom"
                    value={values.managerName}
                    aria-invalid={Boolean(errors.managerName)}
                    onChange={(e) => set("managerName", e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <AeLabel htmlFor="assign-manager-password">
                    Mot de passe (optionnel)
                  </AeLabel>
                  <AeInput
                    id="assign-manager-password"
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
                Si un compte existe déjà avec cet email, il est réutilisé
                tel quel (mot de passe inchangé).
              </AeFieldHint>

              <AeButton
                type="submit"
                size="lg"
                className="mt-2 w-full"
                disabled={submitting || !wedding}
              >
                {submitting ? (
                  <>
                    <Loader2 aria-hidden className="animate-spin" />
                    Assignation…
                  </>
                ) : (
                  "Assigner le gestionnaire"
                )}
              </AeButton>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
