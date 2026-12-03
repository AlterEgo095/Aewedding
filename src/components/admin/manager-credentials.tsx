"use client";

import * as React from "react";
import { Check, Copy, Info, KeyRound, Mail } from "lucide-react";

import type { AdminManagerInfo } from "@/lib/types";
import { AeBadge } from "@/components/ae/ae-badge";

/**
 * AE WEDDINGS — Panneau d'identifiants du gestionnaire
 *
 * Affiché UNE SEULE fois, juste après la création du compte : le mot de
 * passe temporaire n'est jamais stocké en clair ni reconsultable. Le Super
 * Admin le transmet au gestionnaire par un canal sécurisé.
 */

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = React.useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Presse-papiers indisponible (permission/refus) : sans effet.
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={`Copier ${label}`}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-gold/10 hover:text-gold-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {copied ? (
        <Check aria-hidden className="size-4 text-gold" />
      ) : (
        <Copy aria-hidden className="size-4" />
      )}
    </button>
  );
}

export function ManagerCredentialsPanel({
  manager,
}: {
  manager: AdminManagerInfo;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-2xl border border-gold/25 bg-gold/5 p-4">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 font-ui text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            <Mail aria-hidden className="size-3.5 text-gold" />
            Email de connexion
          </span>
          <CopyButton value={manager.email} label="l'email" />
        </div>
        <p className="mt-1 break-all font-mono text-sm text-cream">
          {manager.email}
        </p>
      </div>

      {manager.accountCreated && manager.temporaryPassword ? (
        <div className="rounded-2xl border border-gold/25 bg-gold/10 p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 font-ui text-[11px] font-semibold uppercase tracking-[0.16em] text-gold-light">
              <KeyRound aria-hidden className="size-3.5" />
              Mot de passe temporaire
            </span>
            <CopyButton
              value={manager.temporaryPassword}
              label="le mot de passe temporaire"
            />
          </div>
          <p className="mt-1 break-all font-mono text-sm font-semibold text-cream">
            {manager.temporaryPassword}
          </p>
          <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
            <Info aria-hidden className="mt-0.5 size-3 shrink-0 text-gold" />
            Affiché une seule fois : transmettez-le au gestionnaire via un
            canal sécurisé. Il pourra le modifier ensuite.
          </p>
        </div>
      ) : (
        <p className="flex items-start gap-1.5 rounded-xl border border-border bg-surface-2/60 px-3.5 py-3 text-[12px] leading-relaxed text-muted-foreground">
          <Info aria-hidden className="mt-0.5 size-3.5 shrink-0 text-gold" />
          Un compte existait déjà avec cet email : il a été promu gestionnaire
          de ce mariage, sans modification de son mot de passe.
        </p>
      )}

      <AeBadge variant="muted" className="mx-auto">
        {manager.accountCreated ? "Compte créé" : "Compte réutilisé"}
      </AeBadge>
    </div>
  );
}
