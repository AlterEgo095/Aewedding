"use client";

import * as React from "react";
import {
  AlertTriangle,
  Armchair,
  ChevronDown,
  ChevronRight,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";

import type {
  GuestDTO,
  HouseholdRsvpStatus,
  HouseholdsResponse,
  TableDTO,
} from "@/lib/types";
import {
  groupHouseholdUnits,
  tableOccupancy,
  willOverbook,
  type HouseholdUnit,
  type OrphanUnit,
  type SeatingUnit,
} from "@/lib/seating-groups";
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
 * AE WEDDINGS — Plan de table PAR FOYERS (Phase 7.5-5 — rétrofit « blocs
 * insécables »)
 *
 * INVARIANT ÉTAPE 5 (décision D-A) : un foyer est une unité INDIVISIBLE —
 * le déplacer le déplace ENTIÈREMENT (POST .../households/[id]/move, un
 * updateMany transactionnel). L'UI ne propose AUCUN déplacement individuel
 * d'un membre de foyer ; seuls les ORPHELINS (sans foyer) restent déplaçables
 * individuellement via PATCH /api/guests/[guestId] (comportement Phase 7).
 *
 * Décisions intégrées :
 *  · D-B — réunification AUTO des foyers dispersés au montage (héritage
 *    Phase 7) via POST .../households/reconcile, JAMAIS silencieuse :
 *    toast nominatif (≤3 foyers) ou compteur (A2) ;
 *  · D-C — foyers entièrement déclinés GRISÉS et HORS remplissage
 *    (tableOccupancy ne compte que les non déclinés) ;
 *  · D-D — surbooking : AlertDialog AVANT validation (Annuler / « Assigner
 *    quand même ») — le serveur reste tolérant (décision 3d / A4) ;
 *  · D-E — foyers dispersés (pré-reconcile) affichés À LEUR TABLE CIBLE
 *    (règle A5 : primary prioritaire) avec badge « Placement dispersé » ;
 *  · A3 — bandeau disperseur dismissible en sessionStorage (clé
 *    seating-dispersed-dismissed-{weddingId}-{count}) : réapparaît si le
 *    nombre de foyers dispersés change ;
 *  · A10 — badges RSVP agrégés : variants success / warning / danger /
 *    outline livrés en 4a (contraste ≥ 4,5:1 vérifié sur #0b0b0d).
 *
 * Props INCHANGÉES (zéro modif de manager-workspace.tsx) : les invités du
 * workspace sont resynchronisés par re-fetch complet après chaque mutation
 * (source de vérité = base, l'UI ne déduit jamais).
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

/** Badge RSVP AGRÉGÉ d'un foyer — variants 4a réutilisés (A10, zéro nouveau). */
const HOUSEHOLD_RSVP_META: Record<
  HouseholdRsvpStatus,
  { label: string; variant: "success" | "warning" | "danger" | "outline" }
> = {
  all_confirmed: { label: "Tous confirmés", variant: "success" },
  partial: { label: "Partiel", variant: "warning" },
  none_confirmed: { label: "En attente", variant: "outline" },
  all_declined: { label: "Décliné", variant: "danger" },
};

const DIALOG_CLASS =
  "glass gap-0 overflow-hidden rounded-3xl border-gold/30 bg-[#0b0b0d]/95 p-0 shadow-[0_24px_80px_rgba(0,0,0,0.7)] sm:max-w-md [&>button]:rounded-full [&>button]:border [&>button]:border-gold/30 [&>button]:bg-gold/10 [&>button]:text-gold-light";

type TableDialogState =
  | { mode: "create" }
  | { mode: "edit"; table: TableDTO }
  | null;

type DeleteTarget = { table: TableDTO } | null;

/** Cible de l'AlertDialog de surbooking (D-D) — action différée capturée. */
type OverbookTarget = {
  title: string;
  description: string;
  confirm: () => void;
} | null;

/** Clé unique d'une unité de placement (spinner par unité). */
function unitKey(unit: SeatingUnit): string {
  return unit.kind === "household"
    ? `h:${unit.householdId}`
    : `o:${unit.guestId}`;
}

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
  const [householdsData, setHouseholdsData] =
    React.useState<HouseholdsResponse | null>(null);
  const [loadingFoyers, setLoadingFoyers] = React.useState(true);
  const [dialog, setDialog] = React.useState<TableDialogState>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<DeleteTarget>(null);
  const [pendingUnit, setPendingUnit] = React.useState<string | null>(null);
  const [busyTable, setBusyTable] = React.useState(false);
  const [overbook, setOverbook] = React.useState<OverbookTarget>(null);
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());

  // Champs du dialogue création / édition
  const [formNumber, setFormNumber] = React.useState("");
  const [formLabel, setFormLabel] = React.useState("");
  const [formCapacity, setFormCapacity] = React.useState("8");
  const [formError, setFormError] = React.useState<string | null>(null);

  /* ---------------------------------------------------------------- */
  /* Chargement foyers + réunification auto (D-B)                      */
  /* ---------------------------------------------------------------- */

  const refreshAll = React.useCallback(async () => {
    // Re-fetch COMPLET après mutation (source de vérité = base) : les
    // invités resynchronisent le workspace (onGuestsChange), les foyers
    // rechargent les agrégats RSVP et les cibles de placement.
    const [foyersRes, guestsRes] = await Promise.all([
      fetch(`/api/weddings/${weddingId}/households`),
      fetch(`/api/weddings/${weddingId}/guests`),
    ]);
    if (foyersRes.ok) {
      const data = (await foyersRes.json()) as HouseholdsResponse;
      setHouseholdsData(data);
    }
    if (guestsRes.ok) {
      const data = (await guestsRes.json()) as { guests: GuestDTO[] };
      onGuestsChange(data.guests);
    }
  }, [weddingId, onGuestsChange]);

  // Garde : le montage (fetch + reconcile éventuel) ne tourne QU'UNE FOIS
  // par mariage — un changement d'identité de callback ne re-déclenche pas.
  const mountedForRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (mountedForRef.current === weddingId) return;
    mountedForRef.current = weddingId;

    async function init() {
      setLoadingFoyers(true);
      try {
        const res = await fetch(`/api/weddings/${weddingId}/households`);
        if (!res.ok) return;
        const data = (await res.json()) as HouseholdsResponse;
        setHouseholdsData(data);

        // D-B : dispersion détectée + droits d'écriture → réunification
        // automatique, puis re-fetch complet, puis toast NON silencieux.
        const dispersed = groupHouseholdUnits(data).households.filter(
          (u) => u.dispersed
        );
        if (canWrite && dispersed.length > 0) {
          const reconcileRes = await fetch(
            `/api/weddings/${weddingId}/households/reconcile`,
            { method: "POST" }
          );
          if (reconcileRes.ok) {
            await refreshAll();
            // A2 — nominatif si ≤3, compteur sinon. MAIS seuls les foyers
            // dont la CIBLE existe ont été réunifiés côté serveur (skip
            // table manquante, même règle que reconcileHouseholdTables) :
            // le toast ne nomme JAMAIS un foyer laissé intact.
            const reconciledNames = dispersed
              .filter(
                (u) =>
                  u.tableNumber !== null &&
                  tables.some((t) => t.number === u.tableNumber)
              )
              .map((u) => u.name);
            if (reconciledNames.length > 0) {
              toast({
                title:
                  reconciledNames.length <= 3
                    ? `${reconciledNames.join(", ")} réunifiée${reconciledNames.length > 1 ? "s" : ""}`
                    : `${reconciledNames.length} foyers réunifiés`,
                description:
                  "Héritage de l'ancien plan individuel : chaque foyer est réunifié sur la table de son contact principal. Les foyers restent des blocs insécables.",
              });
            }
          }
        }
      } finally {
        setLoadingFoyers(false);
      }
    }

    void init();
  }, [weddingId, canWrite, refreshAll, toast, tables]);

  /* ---------------------------------------------------------------- */
  /* Bandeau disperseur (A3 — sessionStorage)                          */
  /* ---------------------------------------------------------------- */

  const units = React.useMemo(
    () =>
      groupHouseholdUnits(
        householdsData ?? { households: [], orphans: [] }
      ),
    [householdsData]
  );

  const dispersedHouseholds = React.useMemo(
    () => units.households.filter((u) => u.dispersed),
    [units]
  );
  const dispersedCount = dispersedHouseholds.length;
  const dismissStorageKey = `seating-dispersed-dismissed-${weddingId}-${dispersedCount}`;

  /** Lecture SYNCHRONE du sessionStorage (A3 — PAS localStorage) : le
   *  bandeau réapparaît à la prochaine session si le problème revient, et
   *  réapparaît si le COUNT change (clé différente — gestion A8). La lecture
   *  au rendu élimine toute race d'initialisation de state : après un
   *  dismiss, le bandeau ne réapparaît JAMAIS dans la même session tant que
   *  le count ne change pas. */
  function isDismissedInSession(key: string): boolean {
    if (typeof window === "undefined") return false;
    try {
      return window.sessionStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  }

  // Tick de dismiss : force le re-rendu après le clic (la lecture du storage
  // est faite au rendu, il faut donc un changement d'état pour la rejouer).
  const [dismissTick, setDismissTick] = React.useState(0);

  function dismissDispersedBanner() {
    try {
      window.sessionStorage.setItem(dismissStorageKey, "1");
    } catch {
      /* stockage indisponible — dismiss éphémère */
    }
    setDismissTick((t) => t + 1);
  }

  const dispersedBannerVisible =
    dispersedCount > 0 &&
    !isDismissedInSession(dismissStorageKey) &&
    dismissTick >= 0;

  /* ---------------------------------------------------------------- */
  /* Dérivés d'affichage                                               */
  /* ---------------------------------------------------------------- */

  const tableNumberSet = React.useMemo(
    () => new Set(tables.map((t) => t.number)),
    [tables]
  );

  /** Placé EFFECTIVEMENT : cible non-nulle ET table existante (un foyer dont
   *  la table cible a disparu — héritage Phase 7 — reste visible dans les
   *  non placés, jamais perdu ; le serveur le laisse intact, D-B). */
  const isEffectivelyPlaced = React.useCallback(
    (unit: SeatingUnit) =>
      unit.tableNumber !== null && tableNumberSet.has(unit.tableNumber),
    [tableNumberSet]
  );

  const unitsByTable = React.useMemo(() => {
    const map = new Map<number, SeatingUnit[]>();
    for (const table of tables) map.set(table.number, []);
    const collect = (unit: SeatingUnit) => {
      if (unit.tableNumber !== null && map.has(unit.tableNumber)) {
        map.get(unit.tableNumber)!.push(unit);
      }
    };
    for (const unit of units.households) collect(unit);
    for (const unit of units.orphans) collect(unit);
    return map;
  }, [units, tables]);

  const unplacedUnits = React.useMemo(() => {
    const householdUnits = units.households.filter(
      (u) => !isEffectivelyPlaced(u)
    );
    const orphanUnits = units.orphans.filter((u) => !isEffectivelyPlaced(u));
    return [...householdUnits, ...orphanUnits] as SeatingUnit[];
  }, [units, isEffectivelyPlaced]);

  const totalSeats = React.useMemo(
    () => tables.reduce((sum, t) => sum + t.capacity, 0),
    [tables]
  );
  const placedHouseholds = units.households.filter(isEffectivelyPlaced).length;
  const nextNumber = React.useMemo(
    () => (tables.length === 0 ? 1 : Math.max(...tables.map((t) => t.number)) + 1),
    [tables]
  );

  function toggleExpanded(key: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  /* ---------------------------------------------------------------- */
  /* Mutations                                                         */
  /* ---------------------------------------------------------------- */

  /** Déplacement d'un foyer ENTIER — avec garde AlertDialog si surbooking. */
  function requestHouseholdMove(
    unit: HouseholdUnit,
    tableNumber: number | null
  ) {
    if (unit.tableNumber === tableNumber && !unit.dispersed) return;

    if (tableNumber === null) {
      void doMoveHousehold(unit, null);
      return;
    }

    const target = tables.find((t) => t.number === tableNumber);
    if (target) {
      // Places réellement AJOUTÉES : les membres déjà physiquement à la
      // cible ne comptent pas deux fois ; les déclinés ne consomment rien.
      const alreadyThere = unit.guests.filter(
        (g) =>
          g.tableNumber === tableNumber && g.rsvpStatus !== "declined"
      ).length;
      const added = unit.seatCount - alreadyThere;
      if (added > 0 && willOverbook(target, guests, added)) {
        // D-D : alerte AVANT validation — le serveur, lui, tolère (A4).
        const occupancy = tableOccupancy(guests, target.number);
        setOverbook({
          title: `Dépassement de capacité — table ${target.number}`,
          description: `« ${unit.name} » ajoute ${added} place${added > 1 ? "s" : ""} à la table ${target.number} (${occupancy}/${target.capacity} occupée${target.capacity > 1 ? "s" : ""}). Vous pouvez assigner quand même — la table affichera un dépassement.`,
          confirm: () => void doMoveHousehold(unit, tableNumber),
        });
        return;
      }
    }
    void doMoveHousehold(unit, tableNumber);
  }

  async function doMoveHousehold(
    unit: HouseholdUnit,
    tableNumber: number | null
  ) {
    setPendingUnit(unitKey(unit));
    try {
      const res = await fetch(
        `/api/weddings/${weddingId}/households/${unit.householdId}/move`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tableNumber }),
        }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as
          | { error?: string }
          | null;
        toast({
          title: "Déplacement impossible",
          description: data?.error ?? "Réessayez dans un instant.",
          variant: "destructive",
        });
        return;
      }
      // Bloc insécable : re-fetch COMPLET (base = vérité).
      await refreshAll();
      toast({
        title:
          tableNumber === null
            ? "Foyer retiré du plan de table"
            : `Foyer déplacé vers la table ${tableNumber}`,
        description: `${unit.name} — ${unit.guests.length} membre${unit.guests.length > 1 ? "s" : ""} déplacé${unit.guests.length > 1 ? "s" : ""} ensemble.`,
      });
    } catch {
      toast({
        title: "Connexion impossible",
        description: "Vérifiez votre réseau puis réessayez.",
        variant: "destructive",
      });
    } finally {
      setPendingUnit(null);
    }
  }

  /** Déplacement INDIVIDUEL d'un orphelin (comportement Phase 7 conservé). */
  function requestOrphanMove(orphan: OrphanUnit, tableNumber: number | null) {
    if (orphan.tableNumber === tableNumber) return;

    if (tableNumber === null) {
      void doMoveOrphan(orphan, null);
      return;
    }

    const target = tables.find((t) => t.number === tableNumber);
    if (target) {
      const added = orphan.rsvpStatus === "declined" ? 0 : 1;
      if (willOverbook(target, guests, added)) {
        const occupancy = tableOccupancy(guests, target.number);
        setOverbook({
          title: `Dépassement de capacité — table ${target.number}`,
          description: `« ${orphan.name} » ajoute 1 place à la table ${target.number} (${occupancy}/${target.capacity} occupée${target.capacity > 1 ? "s" : ""}). Vous pouvez assigner quand même — la table affichera un dépassement.`,
          confirm: () => void doMoveOrphan(orphan, tableNumber),
        });
        return;
      }
    }
    void doMoveOrphan(orphan, tableNumber);
  }

  async function doMoveOrphan(orphan: OrphanUnit, tableNumber: number | null) {
    setPendingUnit(unitKey(orphan));
    try {
      const res = await fetch(
        `/api/weddings/${weddingId}/guests/${orphan.guestId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tableNumber }),
        }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as
          | { error?: string }
          | null;
        toast({
          title: "Placement impossible",
          description: data?.error ?? "Réessayez dans un instant.",
          variant: "destructive",
        });
        return;
      }
      await refreshAll();
    } catch {
      toast({
        title: "Connexion impossible",
        description: "Vérifiez votre réseau puis réessayez.",
        variant: "destructive",
      });
    } finally {
      setPendingUnit(null);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Tables CRUD (inchangé Phase 7)                                    */
  /* ---------------------------------------------------------------- */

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
          body: JSON.stringify({ number, label, capacity }),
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
      // La suppression d'une table libère ses invités côté serveur — le
      // re-fetch complet resynchronise foyers + invités.
      await refreshAll();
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
      // Les foyers / invités de cette table redeviennent « non placés » —
      // re-fetch complet (les membres d'un foyer sont libérés ensemble).
      await refreshAll();
      toast({
        title: "Table supprimée",
        description: `Les occupants de la table n° ${target.table.number} sont redevenus « non placés ».`,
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

  /* ---------------------------------------------------------------- */
  /* Fragments d'UI                                                    */
  /* ---------------------------------------------------------------- */

  /** Sélecteur de table pour une UNITÉ (foyer entier ou orphelin). */
  function unitTableSelect(unit: SeatingUnit, variant: "placed" | "unplaced") {
    const key = unitKey(unit);
    const busy = pendingUnit === key;
    const currentValue =
      unit.tableNumber !== null && tableNumberSet.has(unit.tableNumber)
        ? String(unit.tableNumber)
        : "none";
    return (
      <Select
        value={currentValue}
        onValueChange={(value) => {
          const target = value === "none" ? null : Number(value);
          if (unit.kind === "household") {
            requestHouseholdMove(unit, target);
          } else {
            requestOrphanMove(unit, target);
          }
        }}
        disabled={!canWrite || busy}
      >
        <SelectTrigger
          size="sm"
          aria-label={
            unit.kind === "household"
              ? `Table du foyer ${unit.name}`
              : `Table de ${unit.name}`
          }
          className={
            variant === "placed"
              ? "h-8 w-[150px] shrink-0 border-gold/20 bg-surface-2/60 text-xs"
              : "h-8 w-[150px] shrink-0 border-gold/40 bg-gold/5 text-xs"
          }
        >
          {busy ? (
            <Loader2 aria-hidden className="size-3.5 animate-spin text-gold" />
          ) : (
            <SelectValue
              placeholder={variant === "unplaced" ? "Placer à…" : undefined}
            />
          )}
        </SelectTrigger>
        <SelectContent className="border-gold/25 bg-[#0b0b0d] text-cream">
          {variant === "placed" ? (
            <SelectItem value="none">Retirer</SelectItem>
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

  /** Carte unité d'un FOYER (bloc insécable — membres dépliables, D-A). */
  function householdRow(unit: HouseholdUnit, variant: "placed" | "unplaced") {
    const key = unitKey(unit);
    const rsvp = HOUSEHOLD_RSVP_META[unit.rsvpStatus];
    const isOpen = expanded.has(key);
    return (
      <li
        key={key}
        className={
          unit.allDeclined
            ? "rounded-lg border border-gold/10 bg-surface/60 px-2.5 py-2 opacity-60"
            : "rounded-lg border border-gold/20 bg-surface/70 px-2.5 py-2"
        }
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => toggleExpanded(key)}
            aria-expanded={isOpen}
            aria-label={
              isOpen
                ? `Replier les membres du foyer ${unit.name}`
                : `Déplier les membres du foyer ${unit.name}`
            }
            className="flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-gold/10 hover:text-gold-light"
          >
            {isOpen ? (
              <ChevronDown aria-hidden className="size-3.5" />
            ) : (
              <ChevronRight aria-hidden className="size-3.5" />
            )}
          </button>
          <div className="min-w-0 flex-1">
            <p className="flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-cream">
              <Users aria-hidden className="size-3.5 shrink-0 text-gold" />
              <span className="truncate">{unit.name}</span>
              <span className="shrink-0 font-normal text-muted-foreground">
                · {unit.guests.length} pers.
              </span>
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <AeBadge
                variant={rsvp.variant}
                className="px-2 py-0.5 text-[10px]"
              >
                {rsvp.label}
              </AeBadge>
              {unit.dispersed ? (
                <AeBadge
                  variant="warning"
                  className="px-2 py-0.5 text-[10px]"
                >
                  <AlertTriangle aria-hidden />
                  Placement dispersé
                </AeBadge>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {unitTableSelect(unit, variant)}
            {unit.tableNumber !== null && canWrite ? (
              <button
                type="button"
                onClick={() => requestHouseholdMove(unit, null)}
                disabled={pendingUnit === key}
                aria-label={`Retirer le foyer ${unit.name} du plan de table`}
                className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive"
              >
                <LogOut aria-hidden className="size-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Membres dépliés — AUCUN sélecteur individuel (décision D-A). */}
        {isOpen ? (
          <ul
            className="mt-2 space-y-1 border-t border-gold/10 pt-2"
            aria-label={`Membres du foyer ${unit.name}`}
          >
            {unit.guests.map((guest) => {
              const guestMeta = RSVP_META[guest.rsvpStatus];
              const strayed =
                guest.tableNumber !== unit.tableNumber
                  ? guest.tableNumber === null
                    ? " · non placé"
                    : ` · table ${guest.tableNumber}`
                  : "";
              return (
                <li
                  key={guest.id}
                  className="flex items-center gap-2 px-1 py-0.5"
                >
                  <User
                    aria-hidden
                    className={
                      guest.isPrimary
                        ? "size-3 shrink-0 text-gold"
                        : "size-3 shrink-0 text-muted-foreground"
                    }
                  />
                  <span className="min-w-0 flex-1 truncate text-xs text-cream/90">
                    {guest.name}
                    {guest.isPrimary ? " (contact)" : ""}
                    <span className="text-muted-foreground">{strayed}</span>
                  </span>
                  <AeBadge
                    variant={guestMeta.variant}
                    className="shrink-0 px-2 py-0.5 text-[10px]"
                  >
                    {guestMeta.label}
                  </AeBadge>
                </li>
              );
            })}
          </ul>
        ) : null}
      </li>
    );
  }

  /** Ligne d'un ORPHELIN — déplaçable individuellement (Phase 7 conservé). */
  function orphanRow(unit: OrphanUnit, variant: "placed" | "unplaced") {
    const rsvp = RSVP_META[unit.rsvpStatus];
    return (
      <li
        key={unitKey(unit)}
        className={
          unit.rsvpStatus === "declined"
            ? "flex items-center gap-2 rounded-lg border border-gold/10 bg-surface/60 px-2.5 py-1.5 opacity-60"
            : "flex items-center gap-2 rounded-lg border border-gold/10 bg-surface/60 px-2.5 py-1.5"
        }
      >
        <User aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-cream">
          {unit.name}
        </span>
        <AeBadge variant={rsvp.variant} className="shrink-0 px-2 py-0.5 text-[10px]">
          {rsvp.label}
        </AeBadge>
        {unitTableSelect(unit, variant)}
      </li>
    );
  }

  /** Liste des unités d'une table (foyers à leur cible + orphelins). */
  function tableUnitsList(table: TableDTO) {
    const seated = unitsByTable.get(table.number) ?? [];
    if (seated.length === 0) {
      return (
        <p className="px-1.5 py-3 text-xs italic text-muted-foreground">
          Aucun foyer ni invité à cette table.
        </p>
      );
    }
    const householdsHere = seated.filter(
      (u): u is HouseholdUnit => u.kind === "household"
    );
    const orphansHere = seated.filter(
      (u): u is OrphanUnit => u.kind === "orphan"
    );
    return (
      <ul className="space-y-1.5" aria-label={`Occupants de la table ${table.number}`}>
        {householdsHere.map((unit) => householdRow(unit, "placed"))}
        {orphansHere.map((unit) => orphanRow(unit, "placed"))}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-6 px-1">
      {/* Bandeau statistiques — foyers placés / unités non placées */}
      <div className="flex flex-wrap items-center gap-2">
        <AeBadge variant="gold">
          <Armchair aria-hidden />
          {tables.length} table{tables.length > 1 ? "s" : ""}
        </AeBadge>
        <AeBadge variant="solid">
          <Users aria-hidden />
          {placedHouseholds}/{units.households.length} foyer
          {units.households.length > 1 ? "s" : ""} placé
          {placedHouseholds > 1 ? "s" : ""}
        </AeBadge>
        <AeBadge variant="outline">{totalSeats} places au total</AeBadge>
        {unplacedUnits.length > 0 ? (
          <AeBadge variant="muted">
            <AlertTriangle aria-hidden />
            {unplacedUnits.length} non placé
            {unplacedUnits.length > 1 ? "s" : ""}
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

      {/* Bandeau disperseur (D-E + A3) — visible tant que des foyers sont
          dispersés ET non dismissé pour CE count dans CETTE session. */}
      {dispersedBannerVisible ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-4"
        >
          <AlertTriangle
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-amber-300"
          />
          <div className="min-w-0 flex-1 text-sm leading-relaxed text-foreground">
            <span className="font-semibold">
              {dispersedCount} foyer{dispersedCount > 1 ? "s" : ""} réparti
              {dispersedCount > 1 ? "s" : ""} sur plusieurs tables.
            </span>{" "}
            {canWrite
              ? "Les membres d'un foyer forment un bloc insécable : la réunification est appliquée automatiquement sur la table du contact principal."
              : "Consultation seule : un gestionnaire réunifiera automatiquement ces foyers sur la table de leur contact principal."}
          </div>
          <button
            type="button"
            onClick={dismissDispersedBanner}
            aria-label="Masquer l'alerte de dispersion"
            className="flex size-8 shrink-0 items-center justify-center rounded-full text-amber-300 transition-colors hover:bg-amber-400/15"
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
      ) : null}

      {loadingFoyers ? (
        <AeCard
          variant="glass"
          className="flex min-h-[160px] items-center justify-center p-8"
        >
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <Loader2 aria-hidden className="size-4 animate-spin text-gold" />
            Chargement des foyers…
          </div>
        </AeCard>
      ) : tables.length === 0 ? (
        <div className="flex flex-col gap-5">
          <AeCard
            variant="glass"
            className="flex min-h-[260px] items-center justify-center p-8"
          >
            <div className="max-w-sm text-center">
              <Armchair aria-hidden className="mx-auto size-8 text-gold" />
              <p className="mt-3 font-display text-lg font-semibold text-cream">
                Créez votre premier plan de table
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                Ajoutez des tables, réglez leur capacité puis placez vos foyers
                entiers en quelques clics — un foyer est toujours déplacé en
                bloc, et les invités déclinés n&apos;ont pas besoin de place.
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
          {unplacedUnits.length > 0 ? (
            <AeCard variant="glass" className="min-w-0">
              <div className="border-b border-gold/10 px-4 py-3">
                <p className="font-display text-base font-semibold text-cream">
                  Foyers et invités non placés
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {unplacedUnits.length} unité{unplacedUnits.length > 1 ? "s" : ""} à
                  placer
                </p>
              </div>
              <div className="max-h-[420px] overflow-y-auto scrollbar-thin px-2.5 py-2.5">
                <ul className="space-y-1.5" aria-label="Unités non placées">
                  {unplacedUnits.map((unit) =>
                    unit.kind === "household"
                      ? householdRow(unit, "unplaced")
                      : orphanRow(unit, "unplaced")
                  )}
                </ul>
              </div>
            </AeCard>
          ) : null}
        </div>
      ) : (
        <div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          {/* Cartes de tables */}
          <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
            {tables.map((table) => {
              // D-C : remplissage sur les NON déclinés uniquement.
              const occupancy = tableOccupancy(guests, table.number);
              const fillPct = Math.min(
                100,
                Math.round((occupancy / table.capacity) * 100)
              );
              const overbooked = occupancy > table.capacity;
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
                        {occupancy}/{table.capacity} place
                        {table.capacity > 1 ? "s" : ""} occupée
                        {occupancy > 1 ? "s" : ""}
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

                  {/* Barre de remplissage (hors déclinés, D-C) */}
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
                        Capacité dépassée ({occupancy} pour {table.capacity})
                      </p>
                    ) : null}
                  </div>

                  {/* Unités placées (foyers entiers + orphelins) */}
                  <div className="max-h-64 overflow-y-auto scrollbar-thin px-2.5 py-2.5">
                    {tableUnitsList(table)}
                  </div>
                </AeCard>
              );
            })}
          </div>

          {/* Foyers et invités non placés */}
          <AeCard variant="glass" className="min-w-0 lg:sticky lg:top-4">
            <div className="border-b border-gold/10 px-4 py-3">
              <p className="font-display text-base font-semibold text-cream">
                Foyers et invités non placés
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {unplacedUnits.length} unité{unplacedUnits.length > 1 ? "s" : ""} à
                placer
              </p>
            </div>
            <div className="max-h-[420px] overflow-y-auto scrollbar-thin px-2.5 py-2.5">
              {unplacedUnits.length === 0 ? (
                <p className="px-1.5 py-4 text-center text-xs italic text-muted-foreground">
                  Tous les foyers ont leur place.
                </p>
              ) : (
                <ul className="space-y-1.5" aria-label="Unités non placées">
                  {unplacedUnits.map((unit) =>
                    unit.kind === "household"
                      ? householdRow(unit, "unplaced")
                      : orphanRow(unit, "unplaced")
                  )}
                </ul>
              )}
            </div>
          </AeCard>
        </div>
      )}

      {/* Dialogue création / édition de table (inchangé Phase 7) */}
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

      {/* Confirmation de suppression de table (inchangé Phase 7) */}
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
              Les foyers et invités de cette table deviendront « non placés » —
              ils ne sont jamais supprimés. Cette action est immédiate.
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

      {/* AlertDialog surbooking (D-D) — alerte UI-only, serveur tolérant */}
      <AlertDialog
        open={overbook !== null}
        onOpenChange={(next) => {
          if (!next) setOverbook(null);
        }}
      >
        <AlertDialogContent className="border-amber-400/30 bg-[#0b0b0d]/95 sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 font-display text-xl text-cream">
              <AlertTriangle aria-hidden className="size-5 text-amber-300" />
              {overbook?.title}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed text-muted-foreground">
              {overbook?.description}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-gold/30 bg-transparent text-cream hover:bg-gold/10 hover:text-gold-light">
              Annuler
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-amber-400 text-[#050505] hover:bg-amber-300"
              onClick={() => {
                const action = overbook;
                setOverbook(null);
                action?.confirm();
              }}
            >
              Assigner quand même
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
