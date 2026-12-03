import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, CalendarDays, Heart, Mail, MapPin, Sparkles, Users } from "lucide-react";

import { getSessionUser } from "@/lib/auth";
import { toWeddingDTO } from "@/lib/api-helpers";
import { listAccessibleWeddings } from "@/lib/tenancy";
import { AeBadge } from "@/components/ae/ae-badge";
import { AeCard, AeCardContent } from "@/components/ae/ae-card";
import { AeDivider } from "@/components/ae/ae-divider";
import { WeddingCreateButton } from "@/components/dashboard/wedding-create-button";

/**
 * AE WEDDINGS — Accueil du dashboard : liste des mariages du planner.
 *
 * Server Component : lecture directe en base via le garde multi-tenant
 * (listAccessibleWeddings), zéro waterfall client.
 */

export const metadata: Metadata = {
  title: "Vos mariages — AE Weddings",
  robots: { index: false },
};

function formatLongDate(date: string | null): string | null {
  if (!date) return null;
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);
}

export default async function DashboardHomePage() {
  // Garde d'authentification : le layout redirige déjà, mais layout et page
  // peuvent être rendus en parallèle — on ne suppose jamais user non-null.
  const user = await getSessionUser();
  if (!user) {
    redirect("/");
  }
  const weddings = (await listAccessibleWeddings(user.id)).map(toWeddingDTO);

  const totalGuests = weddings.reduce((sum, w) => sum + (w.guestsCount ?? 0), 0);
  const totalInvitations = weddings.reduce((sum, w) => sum + (w.invitationsCount ?? 0), 0);

  const stats = [
    { label: "Mariages", value: weddings.length, icon: Heart },
    { label: "Invités", value: totalGuests, icon: Users },
    { label: "Invitations", value: totalInvitations, icon: Sparkles },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 lg:py-14">
      {/* En-tête d'accueil */}
      <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <AeBadge variant="gold" className="mb-4">
            <Sparkles aria-hidden />
            Espace planner
          </AeBadge>
          <h1 className="font-display text-3xl font-bold leading-tight text-cream sm:text-4xl">
            Bonjour {user.name?.split(" ")[0] ?? "à vous"},
            <span className="text-gradient-gold"> vos mariages</span>
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Chaque espace est un tenant isolé : thème, invitations, invités et
            RSVP ne quittent jamais le périmètre de leur mariage.
          </p>
        </div>
        <WeddingCreateButton className="shrink-0" />
      </div>

      {/* Statistiques */}
      <dl className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {stats.map(({ label, value, icon: Icon }) => (
          <div
            key={label}
            className="glass flex items-center gap-4 rounded-2xl border border-gold/15 p-5"
          >
            <span
              aria-hidden
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-gold/30 bg-gold/10 text-gold-light"
            >
              <Icon className="size-5" />
            </span>
            <div>
              <dd className="font-display text-2xl font-bold text-cream">{value}</dd>
              <dt className="font-ui text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
                {label}
              </dt>
            </div>
          </div>
        ))}
      </dl>

      <AeDivider className="my-10" />

      {/* Liste des mariages */}
      <section aria-labelledby="weddings-heading">
        <h2 id="weddings-heading" className="sr-only">
          Liste de vos mariages
        </h2>

        {weddings.length === 0 ? (
          <AeCard variant="glass" className="mx-auto max-w-xl text-center">
            <AeCardContent className="flex flex-col items-center gap-5 p-10">
              <span
                aria-hidden
                className="gold-ring flex h-16 w-16 items-center justify-center rounded-full border border-gold/40 bg-gold/10"
              >
                <Heart className="size-7 text-gold-light" />
              </span>
              <p className="font-display text-xl font-semibold text-cream">
                Créez votre premier mariage
              </p>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Un espace par mariage : l&apos;agent IA générera le thème,
                l&apos;invitation et gérera vos invités sur simple demande.
              </p>
              <WeddingCreateButton />
            </AeCardContent>
          </AeCard>
        ) : (
          <ul className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {weddings.map((wedding) => {
              const dateLabel = formatLongDate(wedding.date);
              return (
                <li key={wedding.id}>
                  <AeCard
                    variant="glass"
                    hoverable
                    className="group h-full transition-transform duration-300 hover:-translate-y-1"
                  >
                    <AeCardContent className="flex h-full flex-col gap-4 p-6">
                      <div className="flex items-start justify-between gap-3">
                        <span
                          aria-hidden
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-gold/40 bg-gold/10 font-display text-sm font-bold text-gold-light"
                        >
                          {wedding.name.slice(0, 2).toUpperCase()}
                        </span>
                        <AeBadge variant="outline">
                          {wedding.guestsCount ?? 0} invité
                          {(wedding.guestsCount ?? 0) > 1 ? "s" : ""}
                        </AeBadge>
                      </div>

                      <div className="min-w-0">
                        <h3 className="truncate font-display text-lg font-semibold leading-snug text-cream">
                          {wedding.name}
                        </h3>
                        <ul className="mt-2 space-y-1.5 text-[13px] text-muted-foreground">
                          {dateLabel ? (
                            <li className="flex items-center gap-2">
                              <CalendarDays aria-hidden className="size-3.5 shrink-0 text-gold" />
                              <span className="truncate capitalize">{dateLabel}</span>
                            </li>
                          ) : null}
                          {wedding.location ? (
                            <li className="flex items-center gap-2">
                              <MapPin aria-hidden className="size-3.5 shrink-0 text-gold" />
                              <span className="truncate">{wedding.location}</span>
                            </li>
                          ) : null}
                          <li className="flex items-center gap-2">
                            <Mail aria-hidden className="size-3.5 shrink-0 text-gold" />
                            <span className="truncate">
                              {(wedding.invitationsCount ?? 0) > 0
                                ? `${wedding.invitationsCount} invitation(s) générée(s)`
                                : "Aucune invitation pour l'instant"}
                            </span>
                          </li>
                        </ul>
                      </div>

                      <Link
                        href={`/dashboard/${wedding.id}`}
                        className="mt-auto inline-flex items-center gap-2 rounded-full px-1 py-1 font-ui text-[12px] font-semibold uppercase tracking-[0.16em] text-gold-light outline-none transition-colors hover:text-gold focus-visible:ring-2 focus-visible:ring-ring/50"
                        aria-label={`Ouvrir l'espace de travail du mariage ${wedding.name}`}
                      >
                        Ouvrir l&apos;espace
                        <ArrowRight
                          aria-hidden
                          className="size-4 transition-transform duration-300 group-hover:translate-x-1"
                        />
                      </Link>
                    </AeCardContent>
                  </AeCard>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
