"use client";

import * as React from "react";
import { Loader2, MapPin, MessageCircle, Save } from "lucide-react";

import type { WeddingDTO } from "@/lib/types";
import { updateWeddingSettingsSchema } from "@/lib/validators";
import { useToast } from "@/hooks/use-toast";
import { AeButton } from "@/components/ae/ae-button";
import { AeCard, AeCardContent, AeCardDescription, AeCardHeader, AeCardTitle } from "@/components/ae/ae-card";
import { AeFieldHint, AeInput, AeLabel } from "@/components/ae/ae-input";

/**
 * AE WEDDINGS — Onglet Paramètres de l'Espace Gestionnaire
 *
 * Formulaire des informations diffusées sur le site public /m/[slug] :
 * identité (nom), date, lieu (salle + adresse), lien de carte et numéro
 * WhatsApp du bouton flottant. Validation partagée (zod) : le client donne
 * un retour immédiat, le serveur réapplique (source de vérité).
 */

type SettingsFormProps = {
  wedding: WeddingDTO;
  canWrite: boolean;
  onSaved: (wedding: WeddingDTO) => void;
};

/** ISO -> "yyyy-mm-dd" pour l'input date (date stockée à midi UTC). */
function toDateInputValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

export function SettingsForm({ wedding, canWrite, onSaved }: SettingsFormProps) {
  const { toast } = useToast();
  const [saving, setSaving] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [form, setForm] = React.useState({
    name: wedding.name,
    date: toDateInputValue(wedding.date),
    venueName: wedding.venueName ?? "",
    location: wedding.location ?? "",
    mapUrl: wedding.mapUrl ?? "",
    whatsappContact: wedding.whatsappContact ?? "",
  });

  // Resynchronise si le mariage est modifié ailleurs (publication, couverture).
  React.useEffect(() => {
    setForm({
      name: wedding.name,
      date: toDateInputValue(wedding.date),
      venueName: wedding.venueName ?? "",
      location: wedding.location ?? "",
      mapUrl: wedding.mapUrl ?? "",
      whatsappContact: wedding.whatsappContact ?? "",
    });
    setFieldErrors({});
  }, [wedding]);

  const setField = (key: keyof typeof form) => (value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWrite || saving) return;

    const payload = {
      name: form.name,
      date: form.date === "" ? null : form.date,
      venueName: form.venueName === "" ? null : form.venueName,
      location: form.location === "" ? null : form.location,
      mapUrl: form.mapUrl === "" ? null : form.mapUrl,
      whatsappContact: form.whatsappContact === "" ? null : form.whatsappContact,
    };

    const parsed = updateWeddingSettingsSchema.safeParse(payload);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".");
        if (!errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/weddings/${wedding.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = (await res.json().catch(() => null)) as
        | { wedding?: WeddingDTO; error?: string }
        | null;

      if (!res.ok || !data?.wedding) {
        throw new Error(data?.error ?? "Enregistrement impossible. Réessayez.");
      }

      onSaved(data.wedding);
      toast({
        title: "Paramètres enregistrés",
        description: "Les informations du site public ont été mises à jour.",
      });
    } catch (error) {
      toast({
        title: "Échec de l'enregistrement",
        description:
          error instanceof Error ? error.message : "Une erreur est survenue.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <AeCard variant="glass">
      <AeCardHeader>
        <AeCardTitle className="flex items-center gap-2.5">
          <MapPin aria-hidden className="size-4 text-gold" />
          Paramètres du mariage
        </AeCardTitle>
        <AeCardDescription>
          Ces informations alimentent le site public : hero, compte à rebours,
          lieu de réception et bouton WhatsApp flottant.
        </AeCardDescription>
      </AeCardHeader>
      <AeCardContent>
        <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <AeLabel htmlFor="settings-name">Noms des mariés *</AeLabel>
              <AeInput
                id="settings-name"
                value={form.name}
                onChange={(e) => setField("name")(e.target.value)}
                placeholder="Marie & Jean"
                maxLength={120}
                disabled={!canWrite || saving}
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={fieldErrors.name ? "settings-name-error" : undefined}
              />
              {fieldErrors.name ? (
                <p id="settings-name-error" role="alert" className="text-xs text-destructive">
                  {fieldErrors.name}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-2">
              <AeLabel htmlFor="settings-date">Date du mariage</AeLabel>
              <AeInput
                id="settings-date"
                type="date"
                value={form.date}
                onChange={(e) => setField("date")(e.target.value)}
                disabled={!canWrite || saving}
                aria-invalid={Boolean(fieldErrors.date)}
                aria-describedby={fieldErrors.date ? "settings-date-error" : undefined}
              />
              {fieldErrors.date ? (
                <p id="settings-date-error" role="alert" className="text-xs text-destructive">
                  {fieldErrors.date}
                </p>
              ) : null}
              <AeFieldHint>Alimente le compte à rebours du site public.</AeFieldHint>
            </div>

            <div className="flex flex-col gap-2">
              <AeLabel htmlFor="settings-venue">Nom de la salle / du lieu</AeLabel>
              <AeInput
                id="settings-venue"
                value={form.venueName}
                onChange={(e) => setField("venueName")(e.target.value)}
                placeholder="Salle Royale Kinshasa"
                maxLength={120}
                disabled={!canWrite || saving}
                aria-invalid={Boolean(fieldErrors.venueName)}
              />
              {fieldErrors.venueName ? (
                <p role="alert" className="text-xs text-destructive">
                  {fieldErrors.venueName}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-2">
              <AeLabel htmlFor="settings-location">Adresse complète</AeLabel>
              <AeInput
                id="settings-location"
                value={form.location}
                onChange={(e) => setField("location")(e.target.value)}
                placeholder="12, avenue de la Justice, Gombe — Kinshasa"
                maxLength={160}
                disabled={!canWrite || saving}
                aria-invalid={Boolean(fieldErrors.location)}
              />
              {fieldErrors.location ? (
                <p role="alert" className="text-xs text-destructive">
                  {fieldErrors.location}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-2">
              <AeLabel htmlFor="settings-map">Lien de carte (Google Maps)</AeLabel>
              <AeInput
                id="settings-map"
                type="url"
                value={form.mapUrl}
                onChange={(e) => setField("mapUrl")(e.target.value)}
                placeholder="https://maps.google.com/..."
                inputMode="url"
                disabled={!canWrite || saving}
                aria-invalid={Boolean(fieldErrors.mapUrl)}
              />
              {fieldErrors.mapUrl ? (
                <p role="alert" className="text-xs text-destructive">
                  {fieldErrors.mapUrl}
                </p>
              ) : null}
              <AeFieldHint>Intégré au site public dans l&apos;onglet Lieu.</AeFieldHint>
            </div>

            <div className="flex flex-col gap-2">
              <AeLabel htmlFor="settings-whatsapp">
                <MessageCircle aria-hidden className="mr-1.5 inline size-3.5 text-gold" />
                WhatsApp de contact
              </AeLabel>
              <AeInput
                id="settings-whatsapp"
                type="tel"
                value={form.whatsappContact}
                onChange={(e) => setField("whatsappContact")(e.target.value)}
                placeholder="+243 810 000 000"
                inputMode="tel"
                disabled={!canWrite || saving}
                aria-invalid={Boolean(fieldErrors.whatsappContact)}
              />
              {fieldErrors.whatsappContact ? (
                <p role="alert" className="text-xs text-destructive">
                  {fieldErrors.whatsappContact}
                </p>
              ) : null}
              <AeFieldHint>
                Indicatif pays + numéro. Bouton WhatsApp flottant sur le site public.
              </AeFieldHint>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-gold/10 pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              {canWrite
                ? "Les modifications sont visibles sur le site public dès sa publication."
                : "Lecture seule : votre rôle d'observation ne permet pas la modification."}
            </p>
            <AeButton type="submit" disabled={!canWrite || saving} className="shrink-0">
              {saving ? <Loader2 aria-hidden className="animate-spin" /> : <Save aria-hidden />}
              {saving ? "Enregistrement..." : "Enregistrer"}
            </AeButton>
          </div>
        </form>
      </AeCardContent>
    </AeCard>
  );
}
