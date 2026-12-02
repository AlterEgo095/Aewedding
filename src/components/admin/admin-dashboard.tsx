"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  ExternalLink,
  Heart,
  Loader2,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  UserCog,
  UserX,
  Users,
} from "lucide-react";

import { useToast } from "@/hooks/use-toast";
import type { AdminManagerInfo, AdminWeddingDTO } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AeBadge } from "@/components/ae/ae-badge";
import { AeButton } from "@/components/ae/ae-button";
import { AeCard } from "@/components/ae/ae-card";
import { WeddingAdminCreateDialog } from "@/components/admin/wedding-admin-create-dialog";
import { ManagerAssignDialog } from "@/components/admin/manager-assign-dialog";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/**
 * AE WEDDINGS — Dashboard global du Super Admin
 *
 * - Statistiques plateforme (total, publiés, brouillons, suspendus).
 * - Table des tenants : gestionnaire, statut, invités, actions.
 * - Actions de modération : suspendre / réactiver, (ré)assigner ou
 *   révoquer un gestionnaire — chaque mutation met à jour la ligne via
 *   le DTO retourné par l'API (pas de refetch global nécessaire).
 */

type ConfirmAction = {
  type: "suspend" | "reactivate" | "revoke";
  wedding: AdminWeddingDTO;
};

function formatWeddingDate(date: string | null): string | null {
  if (!date) return null;
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

/** Badge de statut : la suspension prime sur le cycle de publication. */
function StatusBadge({ wedding }: { wedding: AdminWeddingDTO }) {
  if (wedding.suspendedAt) {
    return (
      <AeBadge
        variant="outline"
        className="border-destructive/40 text-destructive"
      >
        Suspendu
      </AeBadge>
    );
  }
  if (wedding.status === "published") {
    return <AeBadge variant="gold">Publié</AeBadge>;
  }
  return <AeBadge variant="muted">Brouillon</AeBadge>;
}

function StatCard({
  label,
  value,
  icon: Icon,
  emphasized,
}: {
  label: string;
  value: number;
  icon: React.ComponentType<{ className?: string }>;
  emphasized?: boolean;
}) {
  return (
    <AeCard
      variant="glass"
      className={cn("flex flex-col gap-2 p-5", emphasized && "border-gold/35")}
    >
      <span className="flex items-center gap-2 font-ui text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
        <Icon aria-hidden className={cn("size-3.5", emphasized && "text-gold")} />
        {label}
      </span>
      <span
        aria-hidden
        className="font-display text-3xl font-bold leading-none text-cream"
      >
        {value}
      </span>
      <span className="sr-only">{`${value} ${label.toLowerCase()}`}</span>
    </AeCard>
  );
}

export function AdminDashboard({
  initialWeddings,
}: {
  initialWeddings: AdminWeddingDTO[];
}) {
  const router = useRouter();
  const { toast } = useToast();

  const [weddings, setWeddings] = React.useState(initialWeddings);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [assignTarget, setAssignTarget] = React.useState<AdminWeddingDTO | null>(
    null
  );
  const [confirmAction, setConfirmAction] = React.useState<ConfirmAction | null>(
    null
  );
  const [pending, setPending] = React.useState<{
    weddingId: string;
    action: string;
  } | null>(null);

  const stats = React.useMemo(() => {
    const active = weddings.filter((w) => !w.suspendedAt);
    return {
      total: weddings.length,
      published: active.filter((w) => w.status === "published").length,
      drafts: active.filter((w) => w.status === "draft").length,
      suspended: weddings.filter((w) => w.suspendedAt).length,
    };
  }, [weddings]);

  /** Remplace une ligne par la version retournée par l'API. */
  function applyWedding(updated: AdminWeddingDTO) {
    setWeddings((prev) =>
      prev.map((w) => (w.id === updated.id ? updated : w))
    );
  }

  /** Erreur API uniforme : 401 → retour à l'accueil, sinon toast. */
  async function guardResponse(res: Response, data: { error?: string } | null) {
    if (res.status === 401) {
      toast({
        title: "Session expirée",
        description: "Reconnectez-vous pour continuer.",
      });
      router.replace("/");
      return true;
    }
    if (!res.ok) {
      toast({
        title: "Action impossible",
        description: data?.error ?? "Erreur serveur. Réessayez plus tard.",
      });
      return true;
    }
    return false;
  }

  /* -------------------- Modération : suspension ------------------- */

  async function runStatusChange(wedding: AdminWeddingDTO, action: "suspend" | "reactivate") {
    setPending({ weddingId: wedding.id, action });
    try {
      const res = await fetch(`/api/admin/weddings/${wedding.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json().catch(() => null)) as
        | { wedding?: AdminWeddingDTO; error?: string }
        | null;

      if (!(await guardResponse(res, data)) && data?.wedding) {
        applyWedding(data.wedding);
        toast({
          title: action === "suspend" ? "Mariage suspendu" : "Mariage réactivé",
          description:
            action === "suspend"
              ? `« ${wedding.name} » est masqué du public (404) jusqu'à sa réactivation.`
              : `« ${wedding.name} » est de nouveau actif.`,
        });
      }
    } catch {
      toast({
        title: "Connexion impossible",
        description: "Vérifiez votre réseau et réessayez.",
      });
    } finally {
      setPending(null);
      setConfirmAction(null);
    }
  }

  /* ----------------- Modération : gestionnaires ------------------- */

  async function runRevokeManager(wedding: AdminWeddingDTO) {
    setPending({ weddingId: wedding.id, action: "revoke" });
    try {
      const res = await fetch(`/api/admin/weddings/${wedding.id}/manager`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => null)) as
        | { wedding?: AdminWeddingDTO; error?: string }
        | null;

      if (!(await guardResponse(res, data)) && data?.wedding) {
        applyWedding(data.wedding);
        toast({
          title: "Gestionnaire révoqué",
          description: `L'accès à « ${wedding.name} » a été retiré au gestionnaire.`,
        });
      }
    } catch {
      toast({
        title: "Connexion impossible",
        description: "Vérifiez votre réseau et réessayez.",
      });
    } finally {
      setPending(null);
      setConfirmAction(null);
    }
  }

  function onAssignDone(updated: AdminWeddingDTO, manager: AdminManagerInfo) {
    applyWedding(updated);
    setAssignTarget(null);
    toast({
      title: "Gestionnaire assigné",
      description: `${manager.email} orchestre désormais « ${updated.name} ».`,
    });
  }

  function onCreated(updated: AdminWeddingDTO) {
    setWeddings((prev) => [updated, ...prev]);
  }

  const busyRow = (weddingId: string) => pending?.weddingId === weddingId;

  const rowButtonClass =
    "flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-gold/10 hover:text-gold-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40";

  return (
    <>
      <div className="flex flex-col gap-8 px-4 py-8 sm:px-6 lg:px-8">
        {/* ------------------------- En-tête ------------------------- */}
        <section className="flex flex-col gap-2">
          <AeBadge variant="gold" className="w-fit">
            <ShieldCheck aria-hidden />
            Back-office plateforme
          </AeBadge>
          <h1 className="font-display text-2xl font-bold tracking-wide text-cream sm:text-3xl">
            Vue d&apos;ensemble
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Tous les mariages de la plateforme, leur statut de publication et
            leur gestionnaire. Vous pouvez suspendre un mariage, changer de
            gestionnaire ou reprendre la main à tout moment.
          </p>
        </section>

        {/* ------------------------- Statistiques ------------------------- */}
        <section
          aria-label="Statistiques de la plateforme"
          className="grid grid-cols-2 gap-4 lg:grid-cols-4"
        >
          <StatCard label="Mariages" value={stats.total} icon={Heart} emphasized />
          <StatCard label="Publiés" value={stats.published} icon={Sparkles} />
          <StatCard label="Brouillons" value={stats.drafts} icon={CalendarDays} />
          <StatCard label="Suspendus" value={stats.suspended} icon={Pause} />
        </section>

        {/* ------------------------- Table des tenants ------------------------- */}
        <section
          aria-label="Liste des mariages"
          className="flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-semibold text-cream">
              Mariages
              <span className="ml-2 font-ui text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                {stats.total}
              </span>
            </h2>
            <AeButton onClick={() => setCreateOpen(true)}>
              <Plus aria-hidden />
              Nouveau mariage
            </AeButton>
          </div>

          {weddings.length === 0 ? (
            <AeCard variant="glass" className="flex flex-col items-center gap-4 border-dashed border-gold/25 px-6 py-14 text-center">
              <span
                aria-hidden
                className="flex h-14 w-14 items-center justify-center rounded-full border border-gold/30 bg-gold/10"
              >
                <Heart className="size-6 text-gold" />
              </span>
              <div>
                <p className="font-display text-xl font-semibold text-cream">
                  Aucun mariage pour le moment
                </p>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  Créez le premier tenant et déléguez sa gestion à un
                  gestionnaire.
                </p>
              </div>
              <AeButton onClick={() => setCreateOpen(true)}>
                <Plus aria-hidden />
                Créer le premier mariage
              </AeButton>
            </AeCard>
          ) : (
            <AeCard variant="glass" className="overflow-hidden p-0">
              <div className="overflow-x-auto scrollbar-thin">
                <Table className="min-w-[760px]">
                  <TableHeader>
                    <TableRow className="border-gold/15 hover:bg-transparent">
                      <TableHead className="text-muted-foreground">
                        Mariage
                      </TableHead>
                      <TableHead className="text-muted-foreground">
                        Gestionnaire
                      </TableHead>
                      <TableHead className="hidden text-muted-foreground md:table-cell">
                        Date
                      </TableHead>
                      <TableHead className="text-muted-foreground">
                        Statut
                      </TableHead>
                      <TableHead className="hidden text-muted-foreground md:table-cell">
                        Invités
                      </TableHead>
                      <TableHead className="text-right text-muted-foreground">
                        Actions
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {weddings.map((wedding) => {
                      const busy = busyRow(wedding.id);
                      const publicVisible =
                        wedding.status === "published" && !wedding.suspendedAt;
                      const dateLabel = formatWeddingDate(wedding.date);

                      return (
                        <TableRow
                          key={wedding.id}
                          className="border-gold/10 hover:bg-gold/[0.03]"
                        >
                          {/* Mariage + slug */}
                          <TableCell className="max-w-[220px]">
                            <p className="truncate font-medium text-cream">
                              {wedding.name}
                            </p>
                            <p className="truncate font-mono text-[11px] text-muted-foreground">
                              /m/{wedding.slug}
                            </p>
                          </TableCell>

                          {/* Gestionnaire */}
                          <TableCell className="max-w-[220px]">
                            {wedding.manager ? (
                              <>
                                <p className="truncate text-sm text-cream/90">
                                  {wedding.manager.name ??
                                    wedding.manager.email}
                                </p>
                                <p className="truncate text-[11px] text-muted-foreground">
                                  {wedding.manager.email}
                                  {!wedding.managerActive ? (
                                    <span className="ml-1.5 font-semibold text-destructive">
                                      — accès révoqué
                                    </span>
                                  ) : null}
                                </p>
                              </>
                            ) : (
                              <span className="text-sm text-muted-foreground">
                                Aucun gestionnaire
                              </span>
                            )}
                          </TableCell>

                          {/* Date */}
                          <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                            {dateLabel ?? "—"}
                          </TableCell>

                          {/* Statut */}
                          <TableCell>
                            <StatusBadge wedding={wedding} />
                          </TableCell>

                          {/* Invités */}
                          <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                            <span className="inline-flex items-center gap-1.5">
                              <Users aria-hidden className="size-3.5" />
                              {wedding.guestsCount ?? 0}
                            </span>
                          </TableCell>

                          {/* Actions */}
                          <TableCell className="text-right">
                            <div
                              className="flex items-center justify-end gap-1"
                              role="group"
                              aria-label={`Actions pour ${wedding.name}`}
                            >
                              {/* Voir le site public (si visible) */}
                              {publicVisible ? (
                                <AeButton
                                  asChild
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Ouvrir le site public de ${wedding.name}`}
                                  title="Ouvrir le site public"
                                >
                                  <a
                                    href={`/m/${wedding.slug}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    <ExternalLink aria-hidden />
                                  </a>
                                </AeButton>
                              ) : null}

                              {/* Suspendre / Réactiver */}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  setConfirmAction({
                                    type: wedding.suspendedAt
                                      ? "reactivate"
                                      : "suspend",
                                    wedding,
                                  })
                                }
                                aria-label={
                                  wedding.suspendedAt
                                    ? `Réactiver ${wedding.name}`
                                    : `Suspendre ${wedding.name}`
                                }
                                title={
                                  wedding.suspendedAt
                                    ? "Réactiver le mariage"
                                    : "Suspendre le mariage"
                                }
                                className={rowButtonClass}
                              >
                                {busy && pending?.action === "suspend" ? (
                                  <Loader2 aria-hidden className="size-4 animate-spin" />
                                ) : wedding.suspendedAt ? (
                                  <Play aria-hidden className="size-4" />
                                ) : (
                                  <Pause aria-hidden className="size-4" />
                                )}
                              </button>

                              {/* Changer de gestionnaire */}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setAssignTarget(wedding)}
                                aria-label={`Changer le gestionnaire de ${wedding.name}`}
                                title="Changer de gestionnaire"
                                className={rowButtonClass}
                              >
                                <UserCog aria-hidden className="size-4" />
                              </button>

                              {/* Révoquer le gestionnaire */}
                              {wedding.manager && wedding.managerActive ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    setConfirmAction({
                                      type: "revoke",
                                      wedding,
                                    })
                                  }
                                  aria-label={`Révoquer l'accès du gestionnaire de ${wedding.name}`}
                                  title="Révoquer le gestionnaire"
                                  className={cn(
                                    rowButtonClass,
                                    "hover:bg-destructive/10 hover:text-destructive"
                                  )}
                                >
                                  <UserX aria-hidden className="size-4" />
                                </button>
                              ) : null}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </AeCard>
          )}
        </section>
      </div>

      {/* ------------------------- Dialogs ------------------------- */}
      <WeddingAdminCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={onCreated}
      />

      <ManagerAssignDialog
        wedding={assignTarget}
        open={assignTarget !== null}
        onOpenChange={(open) => {
          if (!open) setAssignTarget(null);
        }}
        onDone={onAssignDone}
      />

      {/* Confirmation de modération */}
      <AlertDialog
        open={confirmAction !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null);
        }}
      >
        <AlertDialogContent className="glass rounded-3xl border-gold/30 bg-[#0b0b0d]/95 sm:max-w-md [&>button]:rounded-full [&>button]:border [&>button]:border-gold/30 [&>button]:bg-gold/10 [&>button]:text-gold-light">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-xl text-cream">
              {confirmAction?.type === "suspend"
                ? "Suspendre ce mariage ?"
                : confirmAction?.type === "reactivate"
                  ? "Réactiver ce mariage ?"
                  : "Révoquer le gestionnaire ?"}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed text-muted-foreground">
              {!confirmAction
                ? ""
                : confirmAction.type === "suspend"
                  ? `« ${confirmAction.wedding.name} » sera immédiatement masqué du public (404 sur /m/${confirmAction.wedding.slug}). Le gestionnaire conserve son accès.`
                  : confirmAction.type === "reactivate"
                    ? `« ${confirmAction.wedding.name} » redeviendra visible du public s'il est publié.`
                    : `Le gestionnaire de « ${confirmAction.wedding.name} » perdra immédiatement tout accès à cet espace. Le mariage restera intact.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-3 sm:gap-2">
            <AlertDialogCancel asChild>
              <AeButton variant="outline" size="sm">
                Annuler
              </AeButton>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <AeButton
                variant={confirmAction?.type === "revoke" ? "dark" : "primary"}
                size="sm"
                disabled={pending !== null}
                onClick={() => {
                  if (!confirmAction) return;
                  if (confirmAction.type === "revoke") {
                    void runRevokeManager(confirmAction.wedding);
                  } else {
                    void runStatusChange(
                      confirmAction.wedding,
                      confirmAction.type
                    );
                  }
                }}
              >
                {pending !== null ? (
                  <>
                    <Loader2 aria-hidden className="animate-spin" />
                    Traitement…
                  </>
                ) : confirmAction?.type === "suspend" ? (
                  "Suspendre"
                ) : confirmAction?.type === "reactivate" ? (
                  "Réactiver"
                ) : (
                  "Révoquer"
                )}
              </AeButton>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
