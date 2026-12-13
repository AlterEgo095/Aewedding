"use client";

import * as React from "react";
import {
  ChevronDown,
  Copy,
  Download,
  FileUp,
  Home,
  Loader2,
  MailCheck,
  Trash2,
  UserPlus,
  Users,
  UtensilsCrossed,
} from "lucide-react";

import type {
  GuestDTO,
  HouseholdDTO,
  ImportGuestsResponse,
  TableDTO,
  WeddingDTO,
} from "@/lib/types";
import { useToast } from "@/hooks/use-toast";
import { AeBadge } from "@/components/ae/ae-badge";
import { AeButton } from "@/components/ae/ae-button";
import { AeInput, AeTextarea } from "@/components/ae/ae-input";
import { Checkbox } from "@/components/ui/checkbox";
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

/**
 * AE WEDDINGS — Panneau des invités (Phase 7.5-4a — dashboard PAR FOYER)
 *
 * Les invités sont regroupés par foyer (Household) : carte par foyer avec
 * badge RSVP AGRÉGÉ (calculé à la volée côté serveur), membres dépliables,
 * ajout d'un invité au foyer, suppression du foyer (cascade). Les invités
 * hors foyer restent VISIBLES et manipulables dans la section « Invités non
 * regroupés » (décision D6 — la réassignation sans duplication est hors
 * périmètre 4a : créer un foyer pour un orphelin duplique l'invité).
 *
 * Flux de données (décision D9) : fetch bulk au mount
 * (GET /api/weddings/{id}/households → { households, orphans }) puis
 * RE-FETCH complet après chaque mutation — pas d'optimistic. La liste plate
 * héritée reste synchronisée via onGuestsChange([...membres, ...orphelins]).
 *
 * Non-régression (décision D7) : ajout en masse, IMPORT CSV (fichier analysé
 * côté client + revalidation serveur) et EXPORT CSV conservés dans
 * l'en-tête ; l'ajout en masse crée des orphelins (cohérent). Suppression
 * individuelle conservée pour les orphelins — les membres d'un foyer sont
 * gérés via les actions du foyer (ajout / suppression du foyer entier).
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

/** Badge RSVP AGRÉGÉ d'un foyer — variants sémantiques (décision D8). */
const HOUSEHOLD_RSVP_META: Record<
  HouseholdDTO["rsvpStatus"],
  { label: string; variant: "success" | "warning" | "outline" | "danger" }
> = {
  all_confirmed: { label: "Tous confirmés", variant: "success" },
  partial: { label: "Partiel", variant: "warning" },
  none_confirmed: { label: "En attente", variant: "outline" },
  all_declined: { label: "Décliné", variant: "danger" },
};

const DIALOG_CLASS =
  "glass gap-0 overflow-hidden rounded-3xl border-gold/30 bg-[#0b0b0d]/95 p-0 shadow-[0_24px_80px_rgba(0,0,0,0.7)] sm:max-w-md [&>button]:rounded-full [&>button]:border [&>button]:border-gold/30 [&>button]:bg-gold/10 [&>button]:text-gold-light";

const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;

/**
 * Normalisation locale (miroir de normalizeName côté serveur, sans import du
 * module tenancy — celui-ci tire le client Prisma dans le bundle client).
 */
function normalizeLocal(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Ligne analysée du CSV d'import — avec motif d'exclusion éventuel. */
type ParsedRow = {
  name: string;
  email: string | null;
  tableNumber: number | null;
  dietaryReqs: string | null;
  /** Présent déjà dans la liste (le serveur le sautera). */
  duplicate: boolean;
  /** Table inconnue du plan → ligne exclue de l'envoi. */
  invalidTable: boolean;
};

/** Découpe une ligne CSV en cellules (gère les guillemets simples/doubles). */
function splitCsvLine(line: string, separator: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === separator && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

const HEADER_ALIASES: Record<string, "name" | "email" | "table" | "dietary"> = {
  nom: "name",
  name: "name",
  "nom complet": "name",
  invite: "name",
  invité: "name",
  email: "email",
  mail: "email",
  "adresse email": "email",
  courriel: "email",
  table: "table",
  "no table": "table",
  "n° table": "table",
  "numero de table": "table",
  "numéro de table": "table",
  regime: "dietary",
  régime: "dietary",
  "regime alimentaire": "dietary",
  "régime alimentaire": "dietary",
  allergies: "dietary",
};

/**
 * Analyse un CSV d'invités. En-têtes reconnus (nom, email, table, régime) ;
 * sans en-tête reconnu : colonne 1 = nom, 2 = email, 3 = table, 4 = régime.
 */
function parseCsv(text: string, knownTables: Set<number>): ParsedRow[] {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  // Séparateur : celui qui apparaît le plus dans la 1re ligne.
  const first = lines[0];
  const separator =
    (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0)
      ? ";"
      : ",";

  const headerCells = splitCsvLine(first, separator).map((c) =>
    normalizeLocal(c.replace(/"/g, ""))
  );
  const hasHeader = headerCells.some((c) => HEADER_ALIASES[c] !== undefined);

  let columns: (("name" | "email" | "table" | "dietary") | null)[] | null =
    null;
  if (hasHeader) {
    columns = headerCells.map((c) => HEADER_ALIASES[c] ?? null);
    lines.shift();
  }

  const rows: ParsedRow[] = [];
  for (const line of lines) {
    const cells = splitCsvLine(line, separator);
    let name = "";
    let email: string | null = null;
    let tableNumber: number | null = null;
    let dietaryReqs: string | null = null;

    if (columns) {
      for (let i = 0; i < cells.length; i++) {
        const col = columns[i];
        const value = cells[i] ?? "";
        if (col === "name") name = value;
        else if (col === "email" && EMAIL_RE.test(value))
          email = value.toLowerCase();
        else if (col === "table") {
          const n = Number.parseInt(value, 10);
          if (Number.isInteger(n) && n >= 1) tableNumber = n;
        } else if (col === "dietary" && value) dietaryReqs = value;
      }
    } else {
      // Positionnel : nom, email, table, régime.
      name = cells[0] ?? "";
      const emailCandidate = cells[1] ?? "";
      if (EMAIL_RE.test(emailCandidate)) email = emailCandidate.toLowerCase();
      const tableCandidate = Number.parseInt(cells[2] ?? "", 10);
      if (Number.isInteger(tableCandidate) && tableCandidate >= 1)
        tableNumber = tableCandidate;
      dietaryReqs = (cells[3] ?? "") || null;
    }

    name = name.replace(/"/g, "").trim();
    if (name.length === 0) continue;
    rows.push({
      name: name.slice(0, 80),
      email,
      tableNumber,
      dietaryReqs: dietaryReqs ? dietaryReqs.slice(0, 200) : null,
      duplicate: false, // calculé après
      invalidTable: tableNumber !== null && !knownTables.has(tableNumber),
    });
  }

  // Détection des doublons : contre le lot lui-même (hors lignes exclues).
  const seen = new Set<string>();
  for (const row of rows) {
    const key = normalizeLocal(row.name);
    row.duplicate = seen.has(key) && !row.invalidTable;
    if (!row.invalidTable) seen.add(key);
  }
  return rows;
}

/** Analyse un bloc texte « Nom, email » (une ligne = un invité). */
function parseGuestLines(
  text: string
): { name: string; email?: string }[] {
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

/* ------------------------------------------------------------------ */
/* Carte d'un foyer (membres dépliables + actions)                      */
/* ------------------------------------------------------------------ */

function HouseholdCard({
  wedding,
  household,
  canWrite,
  expanded,
  onToggle,
  onAddGuest,
  onDeleteRequest,
  onCopyLink,
}: {
  wedding: WeddingDTO;
  household: HouseholdDTO;
  canWrite: boolean;
  expanded: boolean;
  onToggle: () => void;
  onAddGuest: () => void;
  onDeleteRequest: () => void;
  onCopyLink: (guest: GuestDTO) => void;
}) {
  const rsvp = HOUSEHOLD_RSVP_META[household.rsvpStatus];
  const memberCount = household.guests.length;

  return (
    <li className="rounded-2xl border border-gold/15 bg-surface-2/40">
      {/* En-tête du foyer : bascule de dépliage + badge agrégé */}
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-controls={`members-${household.id}`}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronDown
            aria-hidden
            className={`size-4 shrink-0 text-gold transition-transform duration-200 ${
              expanded ? "" : "-rotate-90"
            }`}
          />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <Home aria-hidden className="size-3.5 shrink-0 text-gold" />
              <span className="truncate font-display text-[15px] font-semibold text-cream">
                {household.name}
              </span>
            </span>
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">
              {memberCount === 0
                ? "Foyer vide"
                : `${memberCount} personne${memberCount > 1 ? "s" : ""}`}
              {household.email ? ` · ${household.email}` : ""}
            </span>
          </span>
        </button>
        <AeBadge variant={rsvp.variant} className="shrink-0">
          {rsvp.label}
        </AeBadge>
      </div>

      {/* Membres dépliables */}
      {expanded ? (
        memberCount === 0 ? (
          <p className="px-4 pb-3 text-[13px] italic text-muted-foreground">
            Aucun membre — utilisez « Ajouter un invité » pour compléter ce
            foyer.
          </p>
        ) : (
          <ul
            id={`members-${household.id}`}
            aria-label={`Membres du foyer ${household.name}`}
            className="space-y-2 px-4 pb-3"
          >
            {household.guests.map((guest) => {
              const meta = RSVP_META[guest.rsvpStatus];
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
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-medium text-cream">
                        {guest.name}
                      </span>
                      {guest.isPrimary ? (
                        <AeBadge
                          variant="outline"
                          className="px-2 py-0.5 text-[10px]"
                        >
                          Principal
                        </AeBadge>
                      ) : null}
                      {guest.isChild ? (
                        <AeBadge
                          variant="gold"
                          className="px-2 py-0.5 text-[10px]"
                        >
                          Enfant
                          {typeof guest.age === "number"
                            ? ` · ${guest.age} ans`
                            : ""}
                        </AeBadge>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                      {guest.email ?? "Sans email"}
                      {guest.tableNumber !== null
                        ? ` · Table ${guest.tableNumber}`
                        : ""}
                      {guest.emailSentAt
                        ? ` · email envoyé le ${new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(new Date(guest.emailSentAt))}`
                        : ""}
                    </span>
                  </span>
                  <AeBadge variant={meta.variant} className="shrink-0">
                    {meta.label}
                  </AeBadge>
                  <button
                    type="button"
                    onClick={() => onCopyLink(guest)}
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
        )
      ) : null}

      {/* Actions du foyer — les écritures restent observer-exclues (décision
          D10) ; « Exporter » est une LECTURE (assertWeddingRead côté route) :
          visible pour tout membre, sans confirmation (aucune mutation) —
          téléchargement natif Phase 7.5-4b. */}
      <div className="flex items-center justify-between gap-2 border-t border-gold/10 px-4 py-2.5">
        {canWrite ? (
          <AeButton variant="ghost" size="sm" onClick={onAddGuest}>
            <UserPlus aria-hidden />
            Ajouter un invité
          </AeButton>
        ) : (
          <span className="text-xs italic text-muted-foreground">
            Lecture seule
          </span>
        )}
        <div className="flex items-center gap-2">
          <AeButton
            variant="ghost"
            size="sm"
            onClick={() =>
              window.open(
                `/api/weddings/${wedding.id}/households/${household.id}/export`,
                "_blank",
                "noopener"
              )
            }
            aria-label={`Exporter le foyer ${household.name} en CSV`}
          >
            <Download aria-hidden />
            Exporter
          </AeButton>
          {canWrite ? (
            <AeButton
              variant="ghost"
              size="sm"
              onClick={onDeleteRequest}
              className="hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 aria-hidden />
              Supprimer le foyer
            </AeButton>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Panneau                                                             */
/* ------------------------------------------------------------------ */

export function GuestsPanel({
  wedding,
  guests,
  tables,
  canWrite,
  onGuestsChange,
}: {
  wedding: WeddingDTO;
  /** Snapshot initial côté serveur — remplacé par le fetch bulk au mount. */
  guests: GuestDTO[];
  /** Plan de table (Phase 7) — pour valider les tables du CSV côté client. */
  tables: TableDTO[];
  /** false pour un observer : écritures (foyers, import, suppression) masquées. */
  canWrite: boolean;
  onGuestsChange: (guests: GuestDTO[]) => void;
}) {
  const { toast } = useToast();

  /* ---------------- Données foyers (fetch bulk au mount, D9) ------- */
  const [households, setHouseholds] = React.useState<HouseholdDTO[] | null>(
    null
  );
  const [orphans, setOrphans] = React.useState<GuestDTO[] | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);

  /** Liste plate synchronisée avec l'espace gestionnaire (plan de table). */
  const syncGuests = React.useCallback(
    (data: { households: HouseholdDTO[]; orphans: GuestDTO[] }) => {
      onGuestsChange([
        ...data.households.flatMap((h) => h.guests),
        ...data.orphans,
      ]);
    },
    [onGuestsChange]
  );

  const refreshHouseholds = React.useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch(`/api/weddings/${wedding.id}/households`);
      const data = (await res.json().catch(() => null)) as
        | ({ households?: HouseholdDTO[]; orphans?: GuestDTO[] } & {
            error?: string;
          })
        | null;
      if (!res.ok || !data?.households || !data.orphans) {
        setLoadError(data?.error ?? "Chargement impossible. Réessayez.");
        return;
      }
      setHouseholds(data.households);
      setOrphans(data.orphans);
      setLoadError(null);
      syncGuests({ households: data.households, orphans: data.orphans });
    } catch {
      setLoadError("Connexion impossible. Vérifiez votre réseau.");
    } finally {
      setRefreshing(false);
    }
  }, [wedding.id, syncGuests]);

  React.useEffect(() => {
    void refreshHouseholds();
  }, [refreshHouseholds]);

  /* ---------------- Ajout en masse (conservé, D7) ------------------ */
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [bulkText, setBulkText] = React.useState("");
  const [bulkError, setBulkError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  /* ---------------- Import CSV (conservé, D7) ---------------------- */
  const [importOpen, setImportOpen] = React.useState(false);
  const [importRows, setImportRows] = React.useState<ParsedRow[] | null>(null);
  const [importFileName, setImportFileName] = React.useState<string | null>(
    null
  );
  const [importError, setImportError] = React.useState<string | null>(null);
  const [importing, setImporting] = React.useState(false);

  /* ---------------- Suppression d'orphelin (conservée) ------------- */
  const [deleteTarget, setDeleteTarget] = React.useState<GuestDTO | null>(
    null
  );
  const [deleting, setDeleting] = React.useState(false);

  /* ---------------- Création d'un foyer ---------------------------- */
  const [createOpen, setCreateOpen] = React.useState(false);
  const [createName, setCreateName] = React.useState("");
  const [createMembers, setCreateMembers] = React.useState("");
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);

  /* ---------------- Ajout d'un invité à un foyer ------------------- */
  const [addTarget, setAddTarget] = React.useState<HouseholdDTO | null>(null);
  const [addName, setAddName] = React.useState("");
  const [addEmail, setAddEmail] = React.useState("");
  const [addChild, setAddChild] = React.useState(false);
  const [addAge, setAddAge] = React.useState("");
  const [addError, setAddError] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);

  /* ---------------- Suppression d'un foyer ------------------------- */
  const [deleteHouseholdTarget, setDeleteHouseholdTarget] =
    React.useState<HouseholdDTO | null>(null);
  const [deletingHousehold, setDeletingHousehold] = React.useState(false);

  /* ---------------- Foyer depuis un orphelin (D6) ------------------ */
  const [orphanBusyId, setOrphanBusyId] = React.useState<string | null>(null);

  /* ---------------- Membres dépliables ------------------------------ */
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const toggleExpanded = React.useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  /* ---------------- Données dérivées -------------------------------- */
  const loading = households === null || orphans === null;
  const allGuests = React.useMemo<GuestDTO[]>(() => {
    if (households === null || orphans === null) return guests;
    return [...households.flatMap((h) => h.guests), ...orphans];
  }, [households, orphans, guests]);

  const stats = React.useMemo(() => {
    const pending = allGuests.filter((g) => g.rsvpStatus === "pending").length;
    const answered = allGuests.length - pending;
    const rate =
      allGuests.length === 0
        ? 0
        : Math.round((answered / allGuests.length) * 100);
    const dietary = allGuests.filter(
      (g) => (g.dietaryReqs ?? "").trim().length > 0
    );
    return {
      householdCount: households?.length ?? 0,
      guestCount: allGuests.length,
      answered,
      rate,
      dietary,
    };
  }, [allGuests, households]);

  const knownTables = React.useMemo(
    () => new Set(tables.map((t) => t.number)),
    [tables]
  );

  const importValidCount =
    importRows?.filter((r) => !r.invalidTable).length ?? 0;
  const exportUrl = `/api/weddings/${wedding.id}/guests/export`;

  /* ---------------- Actions ------------------------------------------ */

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

      if (!res.ok || !data?.guests) {
        setBulkError(data?.error ?? "Ajout impossible. Réessayez.");
        return;
      }

      onGuestsChange(data.guests);
      setDialogOpen(false);
      setBulkText("");
      toast({
        title: "Invités ajoutés",
        description: `${parsed.length} invité(s) rejoint le mariage sans foyer — regroupez-les ensuite. Chacun dispose d'un lien RSVP unique.`,
      });
      void refreshHouseholds();
    } catch {
      setBulkError("Connexion impossible. Vérifiez votre réseau.");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitCreateHousehold(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    setCreateError(null);

    const name = createName.trim();
    if (name.length < 1) {
      setCreateError("Le nom du foyer est requis.");
      return;
    }
    const members = parseGuestLines(createMembers);
    if (members.length === 0) {
      setCreateError(
        "Ajoutez au moins un membre : « Nom » ou « Nom, email » par ligne."
      );
      return;
    }

    setCreating(true);
    try {
      const res = await fetch(`/api/weddings/${wedding.id}/households`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          guests: members,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | { household?: HouseholdDTO; error?: string }
        | null;

      if (!res.ok || !data?.household) {
        setCreateError(data?.error ?? "Création impossible. Réessayez.");
        return;
      }

      setCreateOpen(false);
      setCreateName("");
      setCreateMembers("");
      toast({
        title: "Foyer créé",
        description: `${name} · ${members.length} membre(s). Le premier membre est le contact principal.`,
      });
      void refreshHouseholds();
    } catch {
      setCreateError("Connexion impossible. Vérifiez votre réseau.");
    } finally {
      setCreating(false);
    }
  }

  async function submitAddGuest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!addTarget) return;
    setAddError(null);

    const name = addName.trim();
    if (name.length < 1) {
      setAddError("Le nom de l'invité est requis.");
      return;
    }
    const email = addEmail.trim();
    if (email.length > 0 && !EMAIL_RE.test(email)) {
      setAddError("Adresse email invalide.");
      return;
    }
    const age = addChild && addAge.trim().length > 0 ? Number(addAge) : null;
    if (age !== null && (!Number.isInteger(age) || age < 0 || age > 120)) {
      setAddError("L'âge doit être un nombre entre 0 et 120.");
      return;
    }

    setAdding(true);
    const householdId = addTarget.id;
    const householdName = addTarget.name;
    try {
      const res = await fetch(
        `/api/weddings/${wedding.id}/households/${householdId}/guests`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            email: email.length > 0 ? email : undefined,
            householdId,
            ...(addChild
              ? { isChild: true, age: age ?? undefined }
              : {}),
          }),
        }
      );
      const data = (await res.json().catch(() => null)) as
        | { guest?: GuestDTO; error?: string }
        | null;

      if (!res.ok || !data?.guest) {
        setAddError(data?.error ?? "Ajout impossible. Réessayez.");
        return;
      }

      setAddTarget(null);
      setAddName("");
      setAddEmail("");
      setAddChild(false);
      setAddAge("");
      toast({
        title: "Invité ajouté",
        description: `${name} a rejoint le foyer ${householdName}.`,
      });
      void refreshHouseholds();
    } catch {
      setAddError("Connexion impossible. Vérifiez votre réseau.");
    } finally {
      setAdding(false);
    }
  }

  async function confirmDeleteHousehold() {
    if (!deleteHouseholdTarget) return;
    const target = deleteHouseholdTarget;
    setDeleteHouseholdTarget(null);
    setDeletingHousehold(true);
    try {
      const res = await fetch(
        `/api/weddings/${wedding.id}/households/${target.id}`,
        { method: "DELETE" }
      );
      const data = (await res.json().catch(() => null)) as
        | { deletedGuestCount?: number; error?: string }
        | null;
      if (!res.ok) {
        toast({
          title: "Suppression impossible",
          description: data?.error ?? "Réessayez dans un instant.",
          variant: "destructive",
        });
        return;
      }
      toast({
        title: "Foyer supprimé",
        description: `${target.name} retiré — ${data?.deletedGuestCount ?? 0} membre(s) supprimé(s).`,
      });
      void refreshHouseholds();
    } catch {
      toast({
        title: "Connexion impossible",
        description: "Vérifiez votre réseau puis réessayez.",
        variant: "destructive",
      });
    } finally {
      setDeletingHousehold(false);
    }
  }

  async function confirmDeleteGuest() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/weddings/${wedding.id}/guests/${target.id}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as
          | { error?: string }
          | null;
        toast({
          title: "Suppression impossible",
          description: data?.error ?? "Réessayez dans un instant.",
          variant: "destructive",
        });
        return;
      }
      toast({
        title: "Invité retiré",
        description: `${target.name} a été supprimé(e) de la liste.`,
      });
      void refreshHouseholds();
    } catch {
      toast({
        title: "Connexion impossible",
        description: "Vérifiez votre réseau puis réessayez.",
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  }

  async function createHouseholdForOrphan(guest: GuestDTO) {
    setOrphanBusyId(guest.id);
    try {
      const res = await fetch(`/api/weddings/${wedding.id}/households`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: guest.name,
          guests: [
            {
              name: guest.name,
              email: guest.email ?? undefined,
            },
          ],
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | { household?: HouseholdDTO; error?: string }
        | null;
      if (!res.ok || !data?.household) {
        toast({
          title: "Création impossible",
          description: data?.error ?? "Réessayez dans un instant.",
          variant: "destructive",
        });
        return;
      }
      toast({
        title: "Foyer créé",
        description: `Une copie de ${guest.name} a été ajoutée au foyer « ${data.household.name} ». L'invité original reste dans cette liste à regrouper manuellement.`,
      });
      void refreshHouseholds();
    } catch {
      toast({
        title: "Connexion impossible",
        description: "Vérifiez votre réseau puis réessayez.",
        variant: "destructive",
      });
    } finally {
      setOrphanBusyId(null);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Import CSV (conservé à l'identique)                                */
  /* ---------------------------------------------------------------- */

  function handleCsvFile(file: File) {
    setImportError(null);
    if (file.size > 200_000) {
      setImportError("Fichier trop volumineux (200 Ko max).");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      setImportError("Lecture du fichier impossible. Réessayez.");
    };
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      const rows = parseCsv(text, knownTables);
      if (rows.length === 0) {
        setImportError(
          "Aucun invité trouvé. Format attendu : une ligne par invité « Nom, email, table, régime »."
        );
        setImportRows(null);
        return;
      }
      if (rows.length > 200) {
        setImportError(
          "Maximum 200 invités par import — découpez le fichier."
        );
        setImportRows(null);
        return;
      }
      setImportFileName(file.name);
      setImportRows(rows);
    };
    reader.readAsText(file);
  }

  async function submitImport() {
    if (!importRows) return;
    const valid = importRows.filter((r) => !r.invalidTable);
    if (valid.length === 0) {
      setImportError(
        "Toutes les lignes sont exclues (tables inconnues du plan)."
      );
      return;
    }

    setImporting(true);
    setImportError(null);
    try {
      const res = await fetch(
        `/api/weddings/${wedding.id}/guests/import`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guests: valid.map((r) => ({
              name: r.name,
              email: r.email,
              tableNumber: r.tableNumber,
              dietaryReqs: r.dietaryReqs,
            })),
          }),
        }
      );
      const data = (await res.json().catch(() => null)) as
        | (ImportGuestsResponse & { error?: string })
        | null;

      if (!res.ok || !data?.guests) {
        setImportError(data?.error ?? "Import impossible. Réessayez.");
        return;
      }

      onGuestsChange(data.guests);
      setImportOpen(false);
      setImportRows(null);
      setImportFileName(null);
      toast({
        title: "Import réussi",
        description:
          data.skipped.length > 0
            ? `${data.created} invité(s) créé(s) · ${data.skipped.length} doublon(s) ignoré(s).`
            : `${data.created} invité(s) créé(s) avec leur lien RSVP personnel.`,
      });
      void refreshHouseholds();
    } catch {
      setImportError("Connexion impossible. Vérifiez votre réseau.");
    } finally {
      setImporting(false);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Rendu                                                              */
  /* ---------------------------------------------------------------- */

  return (
    <div className="flex h-full min-h-[420px] flex-col gap-4 px-1">
      {/* En-tête : compteurs + actions (D7 — import/export/ajout conservés) */}
      <div className="flex flex-wrap items-center gap-2">
        <AeBadge variant="gold">
          <Home aria-hidden />
          {stats.householdCount} foyer{stats.householdCount > 1 ? "s" : ""}
        </AeBadge>
        <AeBadge variant="solid">
          <Users aria-hidden />
          {stats.guestCount} invité{stats.guestCount > 1 ? "s" : ""}
        </AeBadge>
        <AeBadge variant="outline">{stats.rate}% de réponse</AeBadge>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canWrite ? (
            <AeButton
              variant="ghost"
              size="sm"
              onClick={() => setDialogOpen(true)}
            >
              <UserPlus aria-hidden />
              Ajouter
            </AeButton>
          ) : null}
          {canWrite ? (
            <AeButton
              variant="ghost"
              size="sm"
              onClick={() => setImportOpen(true)}
            >
              <FileUp aria-hidden />
              Importer CSV
            </AeButton>
          ) : null}
          <AeButton variant="ghost" size="sm" asChild>
            <a href={exportUrl} download>
              <Download aria-hidden />
              Exporter CSV
            </a>
          </AeButton>
          {canWrite ? (
            <AeButton
              variant="outline"
              size="sm"
              onClick={() => setCreateOpen(true)}
            >
              <Home aria-hidden />
              Créer un nouveau foyer
            </AeButton>
          ) : null}
        </div>
      </div>

      {/* Taux de réponse */}
      {allGuests.length > 0 ? (
        <div className="rounded-xl border border-gold/15 bg-surface-2/40 px-4 py-3">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Taux de réponse</span>
            <span className="font-semibold text-cream">
              {stats.answered}/{allGuests.length} · {stats.rate}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={stats.rate}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Taux de réponse aux invitations"
            className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface"
          >
            <div
              className="h-full rounded-full bg-[image:var(--gradient-gold)] transition-all duration-500"
              style={{ width: `${stats.rate}%` }}
            />
          </div>
        </div>
      ) : null}

      {/* Régimes alimentaires (note traiteur) */}
      {stats.dietary.length > 0 ? (
        <div className="rounded-xl border border-gold/15 bg-gold/[0.04] px-4 py-3">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-gold-light">
            <UtensilsCrossed aria-hidden className="size-3.5" />
            Régimes alimentaires ({stats.dietary.length})
          </p>
          <ul className="mt-2 space-y-1">
            {stats.dietary.slice(0, 6).map((g) => (
              <li
                key={g.id}
                className="text-[13px] text-muted-foreground"
              >
                <span className="font-medium text-cream">{g.name}</span>
                {" — "}
                <span className="truncate">{g.dietaryReqs}</span>
              </li>
            ))}
          </ul>
          {stats.dietary.length > 6 ? (
            <p className="mt-1.5 text-[11px] italic text-muted-foreground">
              + {stats.dietary.length - 6} autre(s) — visible en intégralité
              dans l&apos;export CSV.
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Corps : skeleton / erreur / vide / sections */}
      {loading ? (
        <div
          className="flex flex-1 flex-col gap-3"
          role="status"
          aria-label="Chargement des foyers"
        >
          <span className="sr-only">
            Chargement des foyers et des invités…
          </span>
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-[72px] animate-pulse rounded-2xl border border-gold/10 bg-surface-2/40"
            />
          ))}
        </div>
      ) : loadError ? (
        <div
          role="alert"
          className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-8 text-center"
        >
          <p className="text-sm font-medium text-destructive">{loadError}</p>
          <AeButton
            variant="outline"
            size="sm"
            onClick={() => void refreshHouseholds()}
            disabled={refreshing}
          >
            {refreshing ? (
              <Loader2 aria-hidden className="animate-spin" />
            ) : null}
            Réessayer
          </AeButton>
        </div>
      ) : allGuests.length === 0 ? (
        <div className="flex min-h-[280px] flex-1 items-center justify-center rounded-xl border border-dashed border-gold/25 bg-gold/[0.03] p-8 text-center">
          <div className="max-w-xs">
            <Home aria-hidden className="mx-auto size-7 text-gold" />
            <p className="mt-3 font-display text-base font-semibold text-cream">
              Créez votre premier foyer
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
              Regroupez les invités qui partagent une même adresse (« Famille
              Dupont ») — ou confiez une liste à l&apos;agent IA, importez un
              CSV ou ajoutez-les manuellement.
            </p>
            {canWrite ? (
              <AeButton
                variant="primary"
                size="sm"
                className="mt-4"
                onClick={() => setCreateOpen(true)}
              >
                <Home aria-hidden />
                Créer un nouveau foyer
              </AeButton>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="scrollbar-thin min-h-0 flex-1 space-y-5 overflow-y-auto rounded-xl border border-gold/15 bg-surface-2/40 p-3">
          {/* Section FOYERS */}
          <section aria-labelledby="households-heading">
            <h3
              id="households-heading"
              className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.14em] text-gold-light"
            >
              Foyers ({households!.length})
            </h3>
            {households!.length === 0 ? (
              <p className="rounded-xl border border-dashed border-gold/25 bg-gold/[0.03] px-4 py-3 text-[13px] italic text-muted-foreground">
                Aucun foyer pour l&apos;instant — regroupez vos invités ci-dessous.
              </p>
            ) : (
              <ul
                aria-label="Liste des foyers"
                className="space-y-2.5"
              >
                {households!.map((household) => (
                  <HouseholdCard
                    key={household.id}
                    wedding={wedding}
                    household={household}
                    canWrite={canWrite}
                    expanded={expanded.has(household.id)}
                    onToggle={() => toggleExpanded(household.id)}
                    onAddGuest={() => {
                      setAddError(null);
                      setAddName("");
                      setAddEmail("");
                      setAddChild(false);
                      setAddAge("");
                      setAddTarget(household);
                    }}
                    onDeleteRequest={() => setDeleteHouseholdTarget(household)}
                    onCopyLink={(guest) => void copyInviteLink(guest)}
                  />
                ))}
              </ul>
            )}
          </section>

          {/* Section INVITÉS NON REGROUPÉS (décision D6 — conservés) */}
          {orphans!.length > 0 ? (
            <section aria-labelledby="orphans-heading">
              <h3
                id="orphans-heading"
                className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.14em] text-gold-light"
              >
                Invités non regroupés ({orphans!.length})
              </h3>
              <ul
                aria-label="Invités sans foyer"
                className="space-y-2.5"
              >
                {orphans!.map((guest) => {
                  const meta = RSVP_META[guest.rsvpStatus];
                  const subtextId = `orphan-hint-${guest.id}`;
                  return (
                    <li
                      key={guest.id}
                      className="rounded-2xl border border-gold/10 bg-surface/70 px-3.5 py-3"
                    >
                      <div className="flex flex-wrap items-center gap-3">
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
                            {guest.tableNumber !== null
                              ? ` · Table ${guest.tableNumber}`
                              : ""}
                          </span>
                        </span>
                        <AeBadge variant={meta.variant} className="shrink-0">
                          {meta.label}
                        </AeBadge>
                        <button
                          type="button"
                          onClick={() => void copyInviteLink(guest)}
                          aria-label={`Copier le lien RSVP personnel de ${guest.name}`}
                          title="Copier le lien RSVP personnel"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-gold/10 hover:text-gold-light focus-visible:ring-2 focus-visible:ring-ring/50"
                        >
                          <Copy aria-hidden className="size-4" />
                        </button>
                        {canWrite ? (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(guest)}
                            aria-label={`Retirer ${guest.name} de la liste`}
                            title="Retirer cet invité"
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/50"
                          >
                            <Trash2 aria-hidden className="size-4" />
                          </button>
                        ) : null}
                      </div>
                      {canWrite ? (
                        <div className="mt-2.5 border-t border-gold/10 pt-2.5">
                          <AeButton
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              void createHouseholdForOrphan(guest)
                            }
                            disabled={orphanBusyId === guest.id}
                            aria-describedby={subtextId}
                          >
                            {orphanBusyId === guest.id ? (
                              <Loader2 aria-hidden className="animate-spin" />
                            ) : (
                              <Home aria-hidden />
                            )}
                            Créer un nouveau foyer avec cet invité
                          </AeButton>
                          <p
                            id={subtextId}
                            className="mt-1.5 text-xs text-cream/60"
                          >
                            Une copie sera créée. L&apos;invité original
                            restera dans cette liste à regrouper manuellement.
                          </p>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>
      )}

      {/* Ajout en masse (conservé) */}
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
        <DialogContent className={DIALOG_CLASS}>
          <span
            aria-hidden
            className="gold-hairline absolute inset-x-10 top-0 z-10"
          />
          <DialogHeader className="relative items-center gap-3 p-8 pb-0 text-center">
            <DialogTitle className="font-display text-2xl font-bold leading-snug text-cream">
              Ajouter des invités
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              Une ligne par invité, au format « Nom, email » (email
              optionnel). Ils arriveront sans foyer — regroupez-les ensuite.
              Maximum 50 par envoi.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={submitBulk}
            className="relative flex flex-col gap-4 p-8 pt-6"
            noValidate
          >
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
              placeholder={
                "Jeanne Dupont, jeanne@exemple.com\nLaurent Martin\nCamille Roy, camille@exemple.com"
              }
              value={bulkText}
              rows={6}
              className="min-h-[140px] resize-none"
              onChange={(e) => setBulkText(e.target.value)}
            />
            <AeButton
              type="submit"
              size="lg"
              className="w-full"
              disabled={submitting}
            >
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

      {/* Création d'un foyer */}
      <Dialog
        open={createOpen}
        onOpenChange={(next) => {
          setCreateOpen(next);
          if (!next) {
            setCreateName("");
            setCreateMembers("");
            setCreateError(null);
          }
        }}
      >
        <DialogContent className={DIALOG_CLASS}>
          <span
            aria-hidden
            className="gold-hairline absolute inset-x-10 top-0 z-10"
          />
          <DialogHeader className="relative items-center gap-3 p-8 pb-0 text-center">
            <DialogTitle className="font-display text-2xl font-bold leading-snug text-cream">
              Créer un nouveau foyer
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              Le premier membre saisi devient le contact principal du foyer
              (destinataire des emails).
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={submitCreateHousehold}
            className="relative flex flex-col gap-4 p-8 pt-6"
            noValidate
          >
            {createError ? (
              <div
                role="alert"
                className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
              >
                {createError}
              </div>
            ) : null}
            <AeInput
              aria-label="Nom du foyer"
              placeholder="Famille Dupont"
              value={createName}
              maxLength={100}
              onChange={(e) => setCreateName(e.target.value)}
            />
            <AeTextarea
              aria-label="Membres du foyer"
              placeholder={
                "Jean Dupont, jean@exemple.com\nMarie Dupont\nLéo Dupont"
              }
              value={createMembers}
              rows={5}
              className="min-h-[120px] resize-none"
              onChange={(e) => setCreateMembers(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Une ligne par membre, au format « Nom, email » (email
              optionnel).
            </p>
            <AeButton
              type="submit"
              size="lg"
              className="w-full"
              disabled={creating}
            >
              {creating ? (
                <>
                  <Loader2 aria-hidden className="animate-spin" />
                  Création…
                </>
              ) : (
                "Créer le foyer"
              )}
            </AeButton>
          </form>
        </DialogContent>
      </Dialog>

      {/* Ajout d'un invité à un foyer */}
      <Dialog
        open={addTarget !== null}
        onOpenChange={(next) => {
          if (!next) setAddTarget(null);
        }}
      >
        <DialogContent className={DIALOG_CLASS}>
          <span
            aria-hidden
            className="gold-hairline absolute inset-x-10 top-0 z-10"
          />
          <DialogHeader className="relative items-center gap-3 p-8 pb-0 text-center">
            <DialogTitle className="font-display text-2xl font-bold leading-snug text-cream">
              Ajouter un invité
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              {addTarget ? `Nouveau membre du foyer « ${addTarget.name} ».` : ""}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={submitAddGuest}
            className="relative flex flex-col gap-4 p-8 pt-6"
            noValidate
          >
            {addError ? (
              <div
                role="alert"
                className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
              >
                {addError}
              </div>
            ) : null}
            <AeInput
              aria-label="Nom de l'invité"
              placeholder="Camille Dupont"
              value={addName}
              maxLength={80}
              onChange={(e) => setAddName(e.target.value)}
            />
            <AeInput
              aria-label="Email (optionnel)"
              type="email"
              placeholder="camille@exemple.com"
              value={addEmail}
              maxLength={160}
              onChange={(e) => setAddEmail(e.target.value)}
            />
            <label className="flex items-center gap-2.5 text-sm text-cream">
              <Checkbox
                checked={addChild}
                onCheckedChange={(checked) => {
                  setAddChild(checked === true);
                  if (checked !== true) setAddAge("");
                }}
                aria-label="Invité enfant"
              />
              Invité enfant (menu enfant, logistique)
            </label>
            {addChild ? (
              <AeInput
                aria-label="Âge de l'enfant (optionnel)"
                type="number"
                min={0}
                max={120}
                inputMode="numeric"
                placeholder="Âge (optionnel)"
                value={addAge}
                onChange={(e) => setAddAge(e.target.value)}
              />
            ) : null}
            <AeButton
              type="submit"
              size="lg"
              className="w-full"
              disabled={adding}
            >
              {adding ? (
                <>
                  <Loader2 aria-hidden className="animate-spin" />
                  Ajout…
                </>
              ) : (
                "Ajouter au foyer"
              )}
            </AeButton>
          </form>
        </DialogContent>
      </Dialog>

      {/* Import CSV (conservé) */}
      <Dialog
        open={importOpen}
        onOpenChange={(next) => {
          setImportOpen(next);
          if (!next) {
            setImportRows(null);
            setImportFileName(null);
            setImportError(null);
          }
        }}
      >
        <DialogContent className={DIALOG_CLASS}>
          <span
            aria-hidden
            className="gold-hairline absolute inset-x-10 top-0 z-10"
          />
          <DialogHeader className="relative items-center gap-3 p-8 pb-0 text-center">
            <DialogTitle className="font-display text-2xl font-bold leading-snug text-cream">
              Importer un CSV
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              Colonnes reconnues :{" "}
              <span className="text-gold-light">nom</span>,{" "}
              <span className="text-gold-light">email</span>,{" "}
              <span className="text-gold-light">table</span>,{" "}
              <span className="text-gold-light">régime</span>. Les doublons
              sont ignorés automatiquement.
            </DialogDescription>
          </DialogHeader>
          <div className="relative flex flex-col gap-4 p-8 pt-6">
            {importError ? (
              <div
                role="alert"
                className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
              >
                {importError}
              </div>
            ) : null}

            {!importRows ? (
              <label
                htmlFor="csv-file"
                className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-gold/30 bg-gold/[0.04] px-6 py-10 text-center transition-colors hover:border-gold/60 hover:bg-gold/[0.08]"
              >
                <FileUp aria-hidden className="size-7 text-gold" />
                <span className="font-display text-base font-semibold text-cream">
                  Choisir un fichier .csv
                </span>
                <span className="text-xs text-muted-foreground">
                  Exemple : « nom,email,table,régime » — 200 invités max.
                </span>
                <input
                  id="csv-file"
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleCsvFile(file);
                    e.target.value = "";
                  }}
                />
              </label>
            ) : (
              <>
                <p className="text-center text-[13px] text-muted-foreground">
                  <span className="font-medium text-cream">
                    {importFileName}
                  </span>{" "}
                  — {importRows.length} ligne(s) · {importValidCount} prête(s)
                  {importRows.some((r) => r.duplicate)
                    ? " · doublons signalés"
                    : ""}
                  {importRows.some((r) => r.invalidTable)
                    ? " · tables inconnues exclues"
                    : ""}
                </p>
                <div
                  aria-label="Prévisualisation du CSV"
                  className="scrollbar-thin max-h-[220px] overflow-y-auto rounded-xl border border-gold/15 bg-surface-2/40 p-2.5"
                >
                  <ul className="space-y-1.5">
                    {importRows.map((row, index) => (
                      <li
                        key={`${row.name}-${index}`}
                        className="flex items-center gap-2 rounded-lg border border-gold/10 bg-surface/60 px-2.5 py-1.5 text-[13px]"
                      >
                        <span className="min-w-0 flex-1 truncate font-medium text-cream">
                          {row.name}
                        </span>
                        {row.email ? (
                          <span className="hidden max-w-[140px] truncate text-[11px] text-muted-foreground sm:block">
                            {row.email}
                          </span>
                        ) : null}
                        {row.tableNumber !== null ? (
                          <AeBadge
                            variant="outline"
                            className="shrink-0 px-2 py-0.5 text-[10px]"
                          >
                            T{row.tableNumber}
                          </AeBadge>
                        ) : null}
                        {row.duplicate ? (
                          <AeBadge
                            variant="muted"
                            className="shrink-0 px-2 py-0.5 text-[10px]"
                          >
                            doublon
                          </AeBadge>
                        ) : null}
                        {row.invalidTable ? (
                          <AeBadge
                            variant="muted"
                            className="shrink-0 border-destructive/40 px-2 py-0.5 text-[10px] text-destructive"
                          >
                            table inconnue
                          </AeBadge>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="flex gap-2">
                  <AeButton
                    variant="ghost"
                    className="flex-1"
                    onClick={() => {
                      setImportRows(null);
                      setImportFileName(null);
                    }}
                  >
                    Choisir un autre fichier
                  </AeButton>
                  <AeButton
                    variant="primary"
                    className="flex-[2]"
                    onClick={() => void submitImport()}
                    disabled={importing || importValidCount === 0}
                  >
                    {importing ? (
                      <>
                        <Loader2 aria-hidden className="animate-spin" />
                        Import…
                      </>
                    ) : (
                      `Importer ${importValidCount} invité${importValidCount > 1 ? "s" : ""}`
                    )}
                  </AeButton>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Confirmation de suppression d'un ORPHELIN (conservée) */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent className="border-gold/25 bg-[#0b0b0d]/95 sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-xl text-cream">
              Retirer {deleteTarget?.name} ?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed text-muted-foreground">
              Son invitation personnelle et son RSVP cesseront d&apos;être
              accessibles. Cette action est immédiate et définitive.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-gold/30 bg-transparent text-cream hover:bg-gold/10 hover:text-gold-light">
              Annuler
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => void confirmDeleteGuest()}
            >
              <Trash2 aria-hidden className="size-4" />
              Retirer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmation de suppression d'un FOYER (régression Phase 7 :
          le onClick de confirmation doit être câblé ET fonctionnel) */}
      <AlertDialog
        open={deleteHouseholdTarget !== null}
        onOpenChange={(next) => {
          if (!next) setDeleteHouseholdTarget(null);
        }}
      >
        <AlertDialogContent className="border-gold/25 bg-[#0b0b0d]/95 sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-xl text-cream">
              Supprimer le foyer {deleteHouseholdTarget?.name} ?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed text-muted-foreground">
              Ce foyer compte {deleteHouseholdTarget?.guests.length ?? 0}{" "}
              membre(s). Le foyer et TOUS ses membres seront supprimés —
              leurs invitations personnelles et RSVP cesseront d&apos;être
              accessibles. Cette action est immédiate et définitive.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-gold/30 bg-transparent text-cream hover:bg-gold/10 hover:text-gold-light">
              Annuler
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => void confirmDeleteHousehold()}
            >
              <Trash2 aria-hidden className="size-4" />
              Supprimer le foyer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
