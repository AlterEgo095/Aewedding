"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Loader2, MailOpen, Search, UserRound } from "lucide-react";

import { AeButton } from "@/components/ae/ae-button";
import { AeCard, AeCardContent } from "@/components/ae/ae-card";
import { AeInput, AeLabel } from "@/components/ae/ae-input";
import type { GuestLookupResponse } from "@/lib/types";

/**
 * AE WEDDINGS — Phase 5 : bloc « Recherche d'invitation » du site public.
 *
 * Un invité qui ne retrouve pas son lien saisit son nom : findGuestByName
 * renvoie SON invitation personnelle (/m/{slug}/invitation/{token}).
 *
 * Sécurité/UX : POST vers l'API (noms jamais dans les URL/logs), validation
 * minimale côté client (2 caractères), erreurs serveur affichées sans
 * détail technique, résultats limités par l'API (6). L'input est en
 * enterkeyhint="search" et le champ en autoCapitalize="none" — la
 * correspondance serveur est déjà insensible à la casse/accents.
 *
 * Accessibilité : aria-live="polite" sur la zone de résultats (les
 * lecteurs d'écran annoncent les correspondances), champ labelisé,
 * états loading/erreur distinguables au-delà de la couleur seule.
 */

type InvitationLookupProps = {
  slug: string;
  weddingName: string;
};

type LookupState =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "results"; matches: GuestLookupResponse["matches"] };

export function InvitationLookup({ slug, weddingName }: InvitationLookupProps) {
  const [name, setName] = React.useState("");
  const [state, setState] = React.useState<LookupState>({ phase: "idle" });

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const query = name.trim();
    if (query.length < 2 || state.phase === "loading") return;

    setState({ phase: "loading" });
    try {
      const res = await fetch(`/api/m/${slug}/invitation/search`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: query }),
      });
      const data = (await res.json().catch(() => null)) as
        | (GuestLookupResponse & { error?: string })
        | null;

      if (!res.ok) {
        setState({
          phase: "error",
          message:
            data?.error ??
            "Recherche impossible pour le moment. Réessayez dans un instant.",
        });
        return;
      }

      setState({ phase: "results", matches: data?.matches ?? [] });
    } catch {
      setState({
        phase: "error",
        message:
          "Connexion impossible. Vérifiez votre réseau puis réessayez.",
      });
    }
  };

  return (
    <section
      id="invitation"
      className="relative mx-auto w-full max-w-3xl scroll-mt-16 px-6 pb-20 sm:pb-24"
      aria-label="Recherche de votre invitation"
    >
      <header className="mb-10 text-center">
        <p className="font-ui text-[11px] uppercase tracking-[0.4em] text-muted-foreground">
          Vous êtes invité(e)
        </p>
        <h2 className="text-gradient-gold font-display mt-4 text-3xl font-bold sm:text-4xl">
          Trouvez votre invitation
        </h2>
        <div aria-hidden="true" className="gold-hairline mx-auto mt-6 w-52" />
        <p className="mx-auto mt-6 max-w-xl text-sm leading-relaxed text-muted-foreground">
          Saisissez le nom indiqué sur votre convocation : votre invitation
          personnelle s&apos;affiche avec le formulaire de réponse pour
          {weddingName ? ` « ${weddingName} »` : " les mariés"}.
        </p>
      </header>

      <AeCard variant="glass">
        <AeCardContent className="pt-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <AeLabel htmlFor="invitation-name">
                Votre nom (com inscrit par les mariés)
              </AeLabel>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <AeInput
                  id="invitation-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex. : Clémence Dubois"
                  autoComplete="off"
                  autoCapitalize="none"
                  enterKeyHint="search"
                  maxLength={80}
                  required
                  className="pl-10"
                  aria-describedby="invitation-name-hint"
                />
              </div>
              <p
                id="invitation-name-hint"
                className="text-xs text-muted-foreground/70"
              >
                Insensible aux accents et majuscules — « clemence » trouve
                « Clémence ».
              </p>
            </div>

            <AeButton
              type="submit"
              variant="primary"
              className="w-full sm:w-auto sm:min-w-[240px]"
              disabled={name.trim().length < 2 || state.phase === "loading"}
            >
              {state.phase === "loading" ? (
                <>
                  <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
                  Recherche en cours…
                </>
              ) : (
                <>
                  <MailOpen aria-hidden className="size-4" />
                  Rechercher mon invitation
                </>
              )}
            </AeButton>
          </form>

          {/* Zone de résultats (annoncée par les lecteurs d'écran) */}
          <div aria-live="polite" className="mt-6">
            {state.phase === "error" ? (
              <p
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
                {state.message}
              </p>
            ) : null}

            {state.phase === "results" ? (
              state.matches.length > 0 ? (
                <ul className="space-y-3">
                  {state.matches.map((match) => (
                    <li
                      key={match.invitationUrl}
                      className="flex flex-col items-start justify-between gap-3 rounded-xl border border-gold/20 bg-surface/60 px-4 py-3.5 sm:flex-row sm:items-center"
                    >
                      <span className="flex items-center gap-3 text-sm text-cream">
                        <UserRound aria-hidden className="size-4 shrink-0 text-gold" />
                        {match.name}
                      </span>
                      <AeButton variant="primary" size="sm" asChild>
                        <Link href={match.invitationUrl} prefetch={false}>
                          Ouvrir mon invitation
                        </Link>
                      </AeButton>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-lg border border-border/50 bg-surface/40 px-4 py-3 text-sm text-muted-foreground">
                  Aucune invitation à ce nom. Vérifiez l&apos;orthographe,
                  essayez avec un prénom seul, ou contactez les mariés via le
                  bouton WhatsApp en bas à droite.
                </p>
              )
            ) : null}
          </div>
        </AeCardContent>
      </AeCard>
    </section>
  );
}
