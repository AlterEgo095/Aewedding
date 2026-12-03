"use client";

import * as React from "react";
import {
  Clock,
  LayoutList,
  Loader2,
  NotebookPen,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";

import type { ProgramEventDTO } from "@/lib/types";
import { programEventSchema, type ProgramEventInput } from "@/lib/validators";
import { useToast } from "@/hooks/use-toast";
import { AeButton } from "@/components/ae/ae-button";
import { AeCard, AeCardContent, AeCardDescription, AeCardHeader, AeCardTitle } from "@/components/ae/ae-card";
import { AeFieldHint, AeInput, AeLabel, AeTextarea } from "@/components/ae/ae-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * AE WEDDINGS — Onglet Programme de l'Espace Gestionnaire
 *
 * CRUD de la timeline diffusée sur /m/[slug] (heure, titre, description).
 * La timeline publique trie sur l'heure : pas de réordonnancement manuel.
 * Formulaire en Dialog (création + édition), suppression avec confirmation
 * légère inline (les événements sont recréables en quelques secondes).
 */

type ProgramManagerProps = {
  weddingId: string;
  program: ProgramEventDTO[];
  canWrite: boolean;
  onProgramChange: (program: ProgramEventDTO[]) => void;
};

type EditorState = {
  open: boolean;
  editing: ProgramEventDTO | null;
  time: string;
  title: string;
  description: string;
  error: string | null;
};

const EMPTY_EDITOR: EditorState = {
  open: false,
  editing: null,
  time: "10:00",
  title: "",
  description: "",
  error: null,
};

function formatTime(time: string): string {
  return time;
}

export function ProgramManager({
  weddingId,
  program,
  canWrite,
  onProgramChange,
}: ProgramManagerProps) {
  const { toast } = useToast();
  const [editor, setEditor] = React.useState<EditorState>(EMPTY_EDITOR);
  const [saving, setSaving] = React.useState(false);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  function openCreate() {
    setEditor({ ...EMPTY_EDITOR, open: true });
  }

  function openEdit(event: ProgramEventDTO) {
    setEditor({
      open: true,
      editing: event,
      time: event.time,
      title: event.title,
      description: event.description ?? "",
      error: null,
    });
  }

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWrite || saving) return;

    const payload: ProgramEventInput = {
      time: editor.time,
      title: editor.title,
      description: editor.description.trim() || null,
    };
    const parsed = programEventSchema.safeParse(payload);
    if (!parsed.success) {
      setEditor((prev) => ({
        ...prev,
        error: parsed.error.issues[0]?.message ?? "Données invalides.",
      }));
      return;
    }

    setSaving(true);
    try {
      const isEdit = editor.editing !== null;
      const res = await fetch(
        isEdit
          ? `/api/weddings/${weddingId}/program/${editor.editing!.id}`
          : `/api/weddings/${weddingId}/program`,
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed.data),
        }
      );
      const data = (await res.json().catch(() => null)) as
        | { event?: ProgramEventDTO; error?: string }
        | null;

      if (!res.ok || !data?.event) {
        throw new Error(data?.error ?? "Enregistrement impossible.");
      }

      const next = isEdit
        ? (program ?? []).map((e) => (e.id === data.event!.id ? data.event! : e))
        : [...(program ?? []), data.event!];
      // La timeline trie sur l'heure (même contrat que l'API et le site public).
      next.sort((a, b) => (a.time === b.time ? a.sortOrder - b.sortOrder : a.time < b.time ? -1 : 1));
      onProgramChange(next);

      toast({
        title: isEdit ? "Événement mis à jour" : "Événement ajouté",
        description: `${data.event.time} — ${data.event.title}`,
      });
      setEditor(EMPTY_EDITOR);
    } catch (error) {
      toast({
        title: "Échec",
        description: error instanceof Error ? error.message : "Une erreur est survenue.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(event: ProgramEventDTO) {
    if (!canWrite || deletingId) return;
    setDeletingId(event.id);
    try {
      const res = await fetch(
        `/api/weddings/${weddingId}/program/${event.id}`,
        { method: "DELETE" }
      );
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error ?? "Suppression impossible.");

      onProgramChange((program ?? []).filter((e) => e.id !== event.id));
      toast({ title: "Événement supprimé", description: `${event.time} — ${event.title}` });
    } catch (error) {
      toast({
        title: "Échec de la suppression",
        description: error instanceof Error ? error.message : "Une erreur est survenue.",
        variant: "destructive",
      });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <AeCard variant="glass">
      <AeCardHeader className="flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <AeCardTitle className="flex items-center gap-2.5">
            <LayoutList aria-hidden className="size-4 text-gold" />
            Programme de la journée
          </AeCardTitle>
          <AeCardDescription>
            Timeline diffusée sur le site public, triée par heure d&apos;arrivée.
          </AeCardDescription>
        </div>
        {canWrite ? (
          <AeButton size="sm" onClick={openCreate} className="shrink-0">
            <Plus aria-hidden />
            Ajouter un événement
          </AeButton>
        ) : null}
      </AeCardHeader>
      <AeCardContent>
        {(program ?? []).length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-gold/15 bg-surface-2/60 px-6 py-12 text-center">
            <NotebookPen aria-hidden className="size-8 text-gold/70" />
            <p className="font-display text-lg font-semibold text-cream">
              Programme vide
            </p>
            <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
              Ajoutez les temps forts de la journée : cérémonie, vin
              d&apos;honneur, réception, ouverture du bal...
            </p>
          </div>
        ) : (
          <ol className="relative flex flex-col gap-0 before:absolute before:bottom-4 before:left-[52px] before:top-4 before:w-px before:bg-gold/20 sm:before:left-[64px]">
            {(program ?? []).map((event) => (
              <li key={event.id} className="relative flex gap-4 py-3 pl-0">
                <span className="z-10 flex h-11 min-w-[88px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gold/40 bg-surface-2 px-3 font-ui text-[13px] font-bold text-gold-light sm:min-w-[100px] sm:h-12">
                  <Clock aria-hidden className="size-3.5 text-gold" />
                  {formatTime(event.time)}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1 rounded-xl border border-gold/10 bg-surface-2/50 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="min-w-0 truncate font-display text-[15px] font-semibold text-cream">
                      {event.title}
                    </h3>
                    {canWrite ? (
                      <span className="flex shrink-0 items-center gap-1">
                        <AeButton
                          variant="ghost"
                          size="sm"
                          onClick={() => openEdit(event)}
                          aria-label={`Modifier l'événement ${event.title}`}
                          className="h-8 w-8 px-0"
                        >
                          <Pencil aria-hidden />
                        </AeButton>
                        <AeButton
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDelete(event)}
                          disabled={deletingId === event.id}
                          aria-label={`Supprimer l'événement ${event.title}`}
                          className="h-8 w-8 px-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          {deletingId === event.id ? (
                            <Loader2 aria-hidden className="animate-spin" />
                          ) : (
                            <Trash2 aria-hidden />
                          )}
                        </AeButton>
                      </span>
                    ) : null}
                  </div>
                  {event.description ? (
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {event.description}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        )}
      </AeCardContent>

      {/* Dialog création / édition */}
      <Dialog
        open={editor.open}
        onOpenChange={(open) => {
          if (!open && !saving) setEditor(EMPTY_EDITOR);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-cream">
              {editor.editing ? "Modifier l'événement" : "Nouvel événement"}
            </DialogTitle>
            <DialogDescription>
              Un événement apparaît sur la timeline publique, triée par heure.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="flex flex-col gap-4" noValidate>
            <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-4">
              <div className="flex flex-col gap-2">
                <AeLabel htmlFor="program-time">Heure</AeLabel>
                <AeInput
                  id="program-time"
                  type="time"
                  value={editor.time}
                  onChange={(e) =>
                    setEditor((prev) => ({ ...prev, time: e.target.value, error: null }))
                  }
                  disabled={saving}
                  aria-invalid={editor.error !== null}
                />
              </div>
              <div className="flex flex-col gap-2">
                <AeLabel htmlFor="program-title">Titre *</AeLabel>
                <AeInput
                  id="program-title"
                  value={editor.title}
                  onChange={(e) =>
                    setEditor((prev) => ({ ...prev, title: e.target.value, error: null }))
                  }
                  placeholder="Cérémonie religieuse"
                  maxLength={100}
                  disabled={saving}
                />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <AeLabel htmlFor="program-description">Description</AeLabel>
              <AeTextarea
                id="program-description"
                value={editor.description}
                onChange={(e) =>
                  setEditor((prev) => ({
                    ...prev,
                    description: e.target.value,
                    error: null,
                  }))
                }
                placeholder="Échange des vœux à la cathédrale Notre-Dame..."
                className="min-h-[90px]"
                maxLength={400}
                disabled={saving}
              />
              <AeFieldHint>{editor.description.length}/400 caractères</AeFieldHint>
            </div>
            {editor.error ? (
              <p role="alert" className="text-xs text-destructive">
                {editor.error}
              </p>
            ) : null}
            <DialogFooter className="gap-2 sm:gap-0">
              <AeButton
                type="button"
                variant="ghost"
                onClick={() => setEditor(EMPTY_EDITOR)}
                disabled={saving}
              >
                Annuler
              </AeButton>
              <AeButton type="submit" disabled={saving}>
                {saving ? (
                  <Loader2 aria-hidden className="animate-spin" />
                ) : (
                  <Plus aria-hidden />
                )}
                {editor.editing ? "Enregistrer" : "Ajouter"}
              </AeButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </AeCard>
  );
}
