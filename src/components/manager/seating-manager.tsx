"use client";

import * as React from "react";
import {
  AlertTriangle,
  Armchair,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Users,
} from "lucide-react";

import type { GuestDTO, TableDTO } from "@/lib/types";
import { useToast } from "@/hooks/use-toast";
import {
  AeBadge,
  AeButton,
  AeCard,
  AeInput,
  AeLabel,
} from "@/components/ae";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/**
 * AE WEDDINGS — Plan de table (Phase 7 — Organisation & Pilotage)
 *
 * Deux zones synchronisées par l'état parent (ManagerSnapshot) :
 *  - gauche : cartes de tables (remplissage, invités placés, déplacement via
 *    sélecteur, édition / suppression) ;
 *  - droite : invités non placés (placement via sélecteur).
 *
 * Toutes les mutations passent par /api/weddings/[weddingId]/tables et
 * /api/weddings/[weddingId]/guests/[guestId] — le serveur revalide le tenant,
 * l'unicité des numéros et l'existence des tables (jamais confiance au client).
 */

const RSVP_META: Record<
  GuestDTO["rsvpStatus"],
  { label: string; variant: "gold" | "solid" | "outline" | "muted" }
> = {
  pending: { label: "En attente", variant: "outline" },
  confirmed: { label: "Confirmé", variant: "solid" },
  maybe: { label: "Peut-être", variant: "gold" },
  declined: { label: "Décliné", variant: "muted" },
};

const DIALOG_CLASS =
  "glass gap-0 overflow-hidden rounded-3xl border-gold/30 bg-[#0b0b0d]/95 p-0 shadow-[0_24px_80px_rgba(0,0,0,0.7)] sm:max-w-md [&>button]:rounded-full [&>button]:border [&>button]:border-gold/30 [&>button]:bg-gold/10 [&>button]:text-gold-light";

type TableDialogState =
  | { mode: "create" }
  | { mode: "edit"; table: TableDTO }
  | null;

type DeleteTarget = { table: TableDTO } | null;

export function SeatingManager({
  weddingId,
  guests,
  tables,
  canWrite,
  onGuestsChange,
  onTablesChange,
}: {
  weddingId: string;
  guests: GuestDTO[];
  tables: TableDTO[];
  canWrite: boolean;
  onGuestsChange: (guests: GuestDTO[]) => void;
  onTablesChange: (tables: TableDTO[]) => void;
}) {
  const { toast } = useToast();
  const [dialog, setDialog] = React.useState<TableDialogState>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<DeleteTarget>(null);
  const [pendingGuestId, setPendingGuestId] = React.useState<string | null>(null);
  const [busyTable, setBusyTable] = React.useState(false);

  // Champs du dialogue création / édition
  const [formNumber, setFormNumber] = React.useState("");
  const [formLabel, setFormLabel] = React.useState("");
  const [formCapacity, setFormCapacity] = React.useState("8");
  const [formError, setFormError] = React.useState<string | null>(null);

  const guestsByTable = React.useMemo(() => {
    const map = new Map<number, GuestDTO[]>();
    for (const table of tables) map.set(table.number, []);
    const unplaced: GuestDTO[] = [];
    for (const guest of guests) {
      if (guest.tableNumber !== null && map.has(guest.tableNumber)) {
        map.get(guest.tableNumber)!.push(guest);
      } else {
        unplaced.push(guest);
      }
    }
    return { map, unplaced };
  }, [guests, tables]);

  const totalSeats = React.useMemo(
    () => tables.reduce((sum, t) => sum + t.capacity, 0),
    [tables]
  );
  const placedCount = guests.length - guestsByTable.unplaced.length;
  const nextNumber = React.useMemo(
    () => (tables.length === 0 ? 1 : Math.max(...tables.map((t) => t.number)) + 1),
    [tables]
  );

  function openCreateDialog() {
    setFormNumber(String(nextNumber));
    setFormLabel("");
    setFormCapacity("8");
    setFormError(null);
    setDialog({ mode: "create" });
  }

  function openEditDialog(table: TableDTO) {
    setFormNumber(String(table.number));
    setFormLabel(table.label ?? "");
    setFormCapacity(String(table.capacity));
    setFormError(null);
    setDialog({ mode: "edit", table });
  }

  /** PATCH d'un invité (placement / libération) — mise à jour locale ciblée. */
  async function moveGuest(guest: GuestDTO, tableNumber: number | null) {
    if (guest.tableNumber === tableNumber) return;
    setPendingGuestId(guest.id);
    try {
      const res = await fetch(`/api/weddings/${weddingId}/guests/${guest.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tableNumber }),
      });
      const data = (await res.json().catch(() => null)) as
        | { guest?: GuestDTO; error?: string }
        | null;
      if (!res.ok || !data?.guest) {
        toast({
          title: "Placement impossible",
          description: data?.error ?? "Réessayez dans un instant.",
          variant: "destructive",
        });
        return;
      }
      const updated = data.guest;
      onGuestsChange(guests.map((g) => (g.id === updated.id ? updated : g)));
    } catch {
      toast({
        title: "Connexion impossible",
        description: "Vérifiez votre réseau puis réessayez.",
        variant: "destructive",
      });
    } finally {
      setPendingGuestId(null);
    }
  }

  async function submitTableForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const capacity = Number.parseInt(formCapacity, 10);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 30) {
      setFormError("Capacité invalide : entre 1 et 30 places.");
      return;
    }
    const number = Number.parseInt(formNumber, 10);
    if (!Number.isInteger(number) || number < 1 || number > 999) {
      setFormError("Numéro de table invalide : entre 1 et 999.");
      return;
    }

    setBusyTable(true);
    try {
      const isEdit = dialog?.mode === "edit";
      const label =
        formLabel.trim().length > 0 ? formLabel.trim().slice(0, 60) : null;

      const res = await fetch(
        isEdit
          ? `/api/weddings/${weddingId}/tables/${(dialog as { table: TableDTO }).table.id}`
          : `/api/weddings/${weddingId}/tables`,
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            isEdit
              ? { number, label, capacity }
              : { number, label, capacity }
          ),
        }
      );
      const data = (await res.json().catch(() => null)) as
        | { tables?: TableDTO[]; error?: string }
        | null;
      if (!res.ok || !data?.tables) {
        setFormError(data?.error ?? "Enregistrement impossible. Réessayez.");
        return;
      }
      onTablesChange(data.tables);
      setDialog(null);
      toast({
        title: isEdit ? "Table mise à jour" : "Table créée",
        description: `Table n° ${number}${label ? ` — ${label}` : ""} · ${capacity} place${capacity > 1 ? "s" : ""}.`,
      });
    } catch {
      setFormError("Connexion impossible. Vérifiez votre réseau.");
    } finally {
      setBusyTable(false);
    }
  }

  async function confirmDeleteTable() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setBusyTable(true);
    try {
      const res = await fetch(
        `/api/weddings/${weddingId}/tables/${target.table.id}`,
        { method: "DELETE" }
      );
      const data = (await res.json().catch(() => null)) as
        | { tables?: TableDTO[]; error?: string }
        | null;
      if (!res.ok || !data?.tables) {
        toast({
          title: "Suppression impossible",
          description: data?.error ?? "Réessayez dans un instant.",
          variant: "destructive",
        });
        return;
      }
      onTablesChange(data.tables);
      // Le serveur libère les invités de cette table — synchronisation locale.
      onGuestsChange(
        guests.map((g) =>
          g.tableNumber === target.table.number ? { ...g, tableNumber: null } : g
        )
      );
      toast({
        title: "Table supprimée",
        description: `Les invités de la table n° ${target.table.number} sont redevenus « non placés ».`,
      });
    } catch {
      toast({
        title: "Connexion impossible",
        description: "Vérifiez votre réseau puis réessayez.",
        variant: "destructive",
      });
    } finally {
      setBusyTable(false);
    }
  }

  /** Sélecteur de table pour un invité (options : toutes les tables + libre). */
  function tableSelect(guest: GuestDTO, variant: "placed" | "unplaced") {
    return (
      <Select
        value={
          guest.tableNumber !== null ? String(guest.tableNumber) : "none"
        }
        onValueChange={(value) => {
          void moveGuest(guest, value === "none" ? null : Number(value));
        }}
        disabled={!canWrite || pendingGuestId === guest.id}
      >
        <SelectTrigger
          size="sm"
          aria-label={`Table de ${guest.name}`}
          className={
            variant === "placed"
              ? "h-8 w-[150px] shrink-0 border-gold/20 bg-surface-2/60 text-xs"
              : "h-8 w-[150px] shrink-0 border-gold/40 bg-gold/5 text-xs"
          }
        >
          {pendingGuestId === guest.id ? (
            <Loader2 aria-hidden className="size-3.5 animate-spin text-gold" />
          ) : (
            <SelectValue
              placeholder={
                variant === "unplaced" ? "Placer à…" : undefined
              }
            />
          )}
        </SelectTrigger>
        <SelectContent className="border-gold/25 bg-[#0b0b0d] text-cream">
          {variant === "placed" ? (
            <SelectItem value="none">Libérer</SelectItem>
          ) : null}
          {tables.map((t) => (
            <SelectItem key={t.id} value={String(t.number)}>
              {t.number}
              {t.label ? ` · ${t.label}` : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  return (
    <div className="flex flex-col gap-6 px-1">
      {/* Bandeau statistiques */}
      <div className="flex flex-wrap items-center gap-2">
        <AeBadge variant="gold">
          <Armchair aria-hidden />
          {tables.length} table{tables.length > 1 ? "s" : ""}
        </AeBadge>
        <AeBadge variant="solid">
          <Users aria-hidden />
          {placedCount}/{guests.length} placé{placedCount > 1 ? "s" : ""}
        </AeBadge>
        <AeBadge variant="outline">{totalSeats} places au total</AeBadge>
        {guestsByTable.unplaced.length > 0 ? (
          <AeBadge variant="muted">
            <AlertTriangle aria-hidden />
            {guestsByTable.unplaced.length} non placé
            {guestsByTable.unplaced.length > 1 ? "s" : ""}
          </AeBadge>
        ) : null}

        {canWrite ? (
          <AeButton
            variant="outline"
            size="sm"
            className="ml-auto"
            onClick={openCreateDialog}
          >
            <Plus aria-hidden />
            Nouvelle table
          </AeButton>
        ) : null}
      </div>

      {tables.length === 0 ? (
        <AeCard variant="glass" className="flex min-h-[260px] items-center justify-center p-8">
          <div className="max-w-sm text-center">
            <Armchair aria-hidden className="mx-auto size-8 text-gold" />
            <p className="mt-3 font-display text-lg font-semibold text-cream">
              Créez votre premier plan de table
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
              Ajoutez des tables, réglez leur capacité puis placez vos invités
              en quelques clics — les invités déclinés n&apos;ont pas besoin de
              place.
            </p>
            {canWrite ? (
              <AeButton
                variant="primary"
                size="sm"
                className="mt-5"
                onClick={openCreateDialog}
              >
                <Plus aria-hidden />
                Nouvelle table
              </AeButton>
            ) : null}
          </div>
        </AeCard>
      ) : (
        <div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          {/* Cartes de tables */}
          <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
            {tables.map((table) => {
              const seated = guestsByTable.map.get(table.number) ?? [];
              const fillPct = Math.min(
                100,
                Math.round((seated.length / table.capacity) * 100)
              );
              const overbooked = seated.length > table.capacity;
              return (
                <AeCard key={table.id} variant="solid" className="overflow-hidden">
                  <div className="flex items-start justify-between gap-3 border-b border-gold/10 px-4 py-3">
                    <div className="min-w-0">
                      <p className="font-display text-base font-semibold text-cream">
                        Table {table.number}
                        {table.label ? (
                          <span className="ml-2 text-sm font-medium text-gold-light">
                            {table.label}
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {seated.length}/{table.capacity} place
                        {table.capacity > 1 ? "s" : ""} occupée
                        {seated.length > 1 ? "s" : ""}
                      </p>
                    </div>
                    {canWrite ? (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditDialog(table)}
                          aria-label={`Modifier la table ${table.number}`}
                          className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-gold/10 hover:text-gold-light"
                        >
                          <Pencil aria-hidden className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ table })}
                          aria-label={`Supprimer la table ${table.number}`}
                          className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive"
                        >
                          <Trash2 aria-hidden className="size-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {/* Barre de remplissage */}
                  <div className="px-4 pt-3">
                    <div
                      role="progressbar"
                      aria-valuenow={fillPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`Remplissage table ${table.number}`}
                      className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2"
                    >
                      <div
                        className={
                          overbooked
                            ? "h-full rounded-full bg-destructive/80"
                            : "h-full rounded-full bg-[image:var(--gradient-gold)] transition-all duration-500"
                        }
                        style={{ width: `${fillPct}%` }}
                      />
                    </div>
                    {overbooked ? (
                      <p className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-destructive">
                        <AlertTriangle aria-hidden className="size-3" />
                        Capacité dépassée ({seated.length} pour {table.capacity})
                      </p>
                    ) : null}
                  </div>

                  {/* Invités placés */}
                  <div className="max-h-56 overflow-y-auto scrollbar-thin px-2.5 py-2.5">
                    {seated.length === 0 ? (
                      <p className="px-1.5 py-3 text-xs italic text-muted-foreground">
                        Aucun invité à cette table.
                      </p>
                    ) : (
                      <ul className="space-y-1.5" aria-label={`Invités de la table ${table.number}`}>
                        {seated.map((guest) => {
                          const rsvp = RSVP_META[guest.rsvpStatus];
                          return (
                            <li
                              key={guest.id}
                              className={
                                guest.rsvpStatus === "declined"
                                  ? "flex items-center gap-2 rounded-lg border border-gold/10 bg-surface/60 px-2.5 py-1.5 opacity-60"
                                  : "flex items-center gap-2 rounded-lg border border-gold/10 bg-surface/60 px-2.5 py-1.5"
                              }
                            >
                              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-cream">
                                {guest.name}
                              </span>
                              <AeBadge variant={rsvp.variant} className="shrink-0 px-2 py-0.5 text-[10px]">
                                {rsvp.label}
                              </AeBadge>
                              {tableSelect(guest, "placed")}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </AeCard>
              );
            })}
          </div>

          {/* Invités non placés */}
          <AeCard variant="glass" className="min-w-0 lg:sticky lg:top-4">
            <div className="border-b border-gold/10 px-4 py-3">
              <p className="font-display text-base font-semibold text-cream">
                Invités non placés
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {guestsByTable.unplaced.length} invité
                {guestsByTable.unplaced.length > 1 ? "s" : ""} à placer
              </p>
            </div>
            <div className="max-h-[420px] overflow-y-auto scrollbar-thin px-2.5 py-2.5">
              {guestsByTable.unplaced.length === 0 ? (
                <p className="px-1.5 py-4 text-center text-xs italic text-muted-foreground">
                  Tous les invités ont leur place.
                </p>
              ) : (
                <ul className="space-y-1.5" aria-label="Invités non placés">
                  {guestsByTable.unplaced.map((guest) => {
                    const rsvp = RSVP_META[guest.rsvpStatus];
                    return (
                      <li
                        key={guest.id}
                        className={
                          guest.rsvpStatus === "declined"
                            ? "flex items-center gap-2 rounded-lg border border-gold/10 bg-surface/60 px-2.5 py-1.5 opacity-60"
                            : "flex items-center gap-2 rounded-lg border border-gold/20 bg-surface/70 px-2.5 py-1.5"
                        }
                      >
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-cream">
                          {guest.name}
                        </span>
                        <AeBadge variant={rsvp.variant} className="shrink-0 px-2 py-0.5 text-[10px]">
                          {rsvp.label}
                        </AeBadge>
                        {tableSelect(guest, "unplaced")}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </AeCard>
        </div>
      )}

      {/* Dialogue création / édition de table */}
      <Dialog
        open={dialog !== null}
        onOpenChange={(next) => {
          if (!next) setDialog(null);
        }}
      >
        <DialogContent className={DIALOG_CLASS}>
          <span aria-hidden className="gold-hairline absolute inset-x-10 top-0 z-10" />
          <DialogHeader className="relative items-center gap-3 p-8 pb-0 text-center">
            <DialogTitle className="font-display text-2xl font-bold leading-snug text-cream">
              {dialog?.mode === "edit" ? `Modifier la table ${dialog.table.number}` : "Nouvelle table"}
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              Numéro affiché, libellé optionnel et capacité (1 à 30 places).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitTableForm} className="relative flex flex-col gap-4 p-8 pt-6" noValidate>
            {formError ? (
              <div
                role="alert"
                className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
              >
                {formError}
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <AeLabel htmlFor="table-number">Numéro</AeLabel>
                <AeInput
                  id="table-number"
                  type="number"
                  min={1}
                  max={999}
                  value={formNumber}
                  onChange={(e) => setFormNumber(e.target.value)}
                  required
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <AeLabel htmlFor="table-capacity">Capacité</AeLabel>
                <AeInput
                  id="table-capacity"
                  type="number"
                  min={1}
                  max={30}
                  value={formCapacity}
                  onChange={(e) => setFormCapacity(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <AeLabel htmlFor="table-label">Libellé (optionnel)</AeLabel>
              <AeInput
                id="table-label"
                placeholder="Table d'honneur, Côté famille…"
                value={formLabel}
                maxLength={60}
                onChange={(e) => setFormLabel(e.target.value)}
              />
            </div>
            <AeButton type="submit" size="lg" className="mt-1 w-full" disabled={busyTable}>
              {busyTable ? (
                <>
                  <Loader2 aria-hidden className="animate-spin" />
                  Enregistrement…
                </>
              ) : dialog?.mode === "edit" ? (
                "Enregistrer"
              ) : (
                "Créer la table"
              )}
            </AeButton>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirmation de suppression */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent className="border-gold/25 bg-[#0b0b0d]/95 sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-xl text-cream">
              Supprimer la table {deleteTarget?.table.number} ?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed text-muted-foreground">
              Les invités de cette table deviendront « non placés » — ils ne
              sont jamais supprimés. Cette action est immédiate.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-gold/30 bg-transparent text-cream hover:bg-gold/10 hover:text-gold-light">
              Annuler
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => void confirmDeleteTable()}
            >
              <Trash2 aria-hidden className="size-4" />
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
