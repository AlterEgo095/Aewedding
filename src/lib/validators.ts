import { z } from "zod";

/**
 * AE WEDDINGS — Schémas de validation partagés (client + serveur)
 * Source unique de vérité : utilisés par les routes API et les formulaires.
 */

export const loginSchema = z.object({
  email: z.email("Adresse email invalide.").max(160),
  password: z
    .string()
    .min(1, "Le mot de passe est requis.")
    .max(72, "Le mot de passe ne peut pas dépasser 72 caractères."),
});

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Le nom doit contenir au moins 2 caractères.")
    .max(80, "Le nom ne peut pas dépasser 80 caractères."),
  email: z.email("Adresse email invalide.").max(160),
  password: z
    .string()
    .min(8, "Le mot de passe doit contenir au moins 8 caractères.")
    .max(72, "Le mot de passe ne peut pas dépasser 72 caractères."),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;

/** Création d'un mariage (dashboard + API). Date "yyyy-mm-dd" optionnelle. */
export const createWeddingSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Le nom du mariage doit contenir au moins 2 caractères.")
    .max(120, "Le nom ne peut pas dépasser 120 caractères."),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide (format attendu : aaaa-mm-jj).")
    .optional()
    .nullable(),
  location: z
    .string()
    .trim()
    .max(160, "Le lieu ne peut pas dépasser 160 caractères.")
    .optional()
    .nullable(),
});

/** Ajout d'invités (manuel ou outil IA). */
export const addGuestsSchema = z.object({
  guests: z
    .array(
      z.object({
        name: z
          .string()
          .trim()
          .min(1, "Le nom de l'invité est requis.")
          .max(80, "Le nom ne peut pas dépasser 80 caractères."),
        email: z
          .email("Adresse email invalide.")
          .max(160)
          .nullable()
          .optional(),
      })
    )
    .min(1, "Fournissez au moins un invité.")
    .max(50, "Maximum 50 invités par requête."),
});

/* ------------------------------------------------------------------ */
/* Phase 7 — Organisation & Pilotage : plan de table, import/export     */
/* ------------------------------------------------------------------ */

/**
 * Édition d'un invité via PATCH (plan de table, régime, identité, RSVP).
 * Tous les champs sont optionnels — au moins un requis (refine).
 * `tableNumber` doit référencer une table EXISTANTE du tenant : la vérification
 * d'existence est faite dans la route (contrainte applicative, pas de FK).
 */
export const guestUpdateSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Le nom de l'invité est requis.")
      .max(80, "Le nom ne peut pas dépasser 80 caractères.")
      .optional(),
    email: z.email("Adresse email invalide.").max(160).nullable().optional(),
    rsvpStatus: z
      .enum(["pending", "confirmed", "declined", "maybe"], {
        message: "Statut RSVP invalide.",
      })
      .optional(),
    tableNumber: z
      .number("Le numéro de table doit être un nombre.")
      .int()
      .min(1, "Le numéro de table doit être au moins 1.")
      .max(999, "Le numéro de table ne peut pas dépasser 999.")
      .nullable()
      .optional(),
    dietaryReqs: z
      .string()
      .trim()
      .max(400, "Le régime ne peut pas dépasser 400 caractères.")
      .nullable()
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Aucune modification fournie.",
  });

/**
 * Import CSV d'invités — le parsing du fichier est fait côté client
 * (aperçu, détection de doublons), la validation reste STRICTE côté serveur.
 * 200 invités max par import (au-delà : renvoyer plusieurs lots).
 */
export const importGuestsSchema = z.object({
  guests: z
    .array(
      z.object({
        name: z
          .string()
          .trim()
          .min(1, "Le nom de l'invité est requis.")
          .max(80, "Le nom ne peut pas dépasser 80 caractères."),
        email: z.email("Adresse email invalide.").max(160).nullable().optional(),
        tableNumber: z
          .number()
          .int()
          .min(1, "Numéro de table invalide.")
          .max(999, "Numéro de table invalide.")
          .nullable()
          .optional(),
        dietaryReqs: z
          .string()
          .trim()
          .max(200, "Le régime ne peut pas dépasser 200 caractères.")
          .nullable()
          .optional(),
      })
    )
    .min(1, "Fournissez au moins un invité.")
    .max(200, "Maximum 200 invités par import."),
});

/** Création d'une table de réception (numéro auto = max+1 si omis). */
export const createTableSchema = z.object({
  number: z
    .number("Le numéro de table doit être un nombre.")
    .int()
    .min(1, "Le numéro de table doit être au moins 1.")
    .max(999, "Le numéro de table ne peut pas dépasser 999.")
    .optional(),
  label: z
    .string()
    .trim()
    .max(60, "Le libellé ne peut pas dépasser 60 caractères.")
    .nullable()
    .optional(),
  capacity: z
    .number("La capacité doit être un nombre.")
    .int()
    .min(1, "La capacité doit être au moins 1 place.")
    .max(30, "La capacité ne peut pas dépasser 30 places.")
    .optional(),
});

/** Édition d'une table de réception via PATCH (au moins un champ). */
export const updateTableSchema = z
  .object({
    number: z
      .number("Le numéro de table doit être un nombre.")
      .int()
      .min(1, "Le numéro de table doit être au moins 1.")
      .max(999, "Le numéro de table ne peut pas dépasser 999.")
      .optional(),
    label: z
      .string()
      .trim()
      .max(60, "Le libellé ne peut pas dépasser 60 caractères.")
      .nullable()
      .optional(),
    capacity: z
      .number("La capacité doit être un nombre.")
      .int()
      .min(1, "La capacité doit être au moins 1 place.")
      .max(30, "La capacité ne peut pas dépasser 30 places.")
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Aucune modification fournie.",
  });

/* ------------------------------------------------------------------ */
/* Phase 7.5 — Foyers (Households)                                     */
/* ------------------------------------------------------------------ */

/**
 * Membre d'un foyer — schéma réutilisable (création de foyer, outil IA
 * addGuestsBulk). `isPrimary` désigne le contact principal du foyer ;
 * `isChild` + `age` alimentent l'affichage dashboard (badge « Enfant »)
 * et les besoins logistiques (chaise haute, garderie).
 */
export const guestSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Le nom de l'invité est requis.")
    .max(80, "Le nom ne peut pas dépasser 80 caractères."),
  email: z.email("Adresse email invalide.").max(160).nullable().optional(),
  isPrimary: z.boolean().optional(),
  isChild: z.boolean().optional(),
  age: z
    .number("L'âge doit être un nombre.")
    .int()
    .min(0, "L'âge ne peut pas être négatif.")
    .max(120, "L'âge ne peut pas dépasser 120.")
    .nullable()
    .optional(),
});

/** Création d'un foyer avec ses membres (au moins un invité). */
export const householdCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Le nom du foyer est requis.")
    .max(100, "Le nom du foyer ne peut pas dépasser 100 caractères."),
  guests: z
    .array(guestSchema)
    .min(1, "Un foyer doit contenir au moins un invité."),
});

/**
 * Ajout d'un invité À UN FOYER EXISTANT (Phase 7.5-4a) — guestSchema sans
 * `isPrimary` (l'action force `isPrimary: false` : le contact principal
 * d'un foyer est posé à la création, jamais via cet ajout) + `householdId`
 * dans le même objet validé par UN SEUL safeParse.
 */
export const guestAddSchema = guestSchema
  .omit({ isPrimary: true })
  .extend({
    householdId: z.string().cuid("Identifiant de foyer invalide."),
  });

/**
 * Déplacement d'un foyer ENTIER vers une table du plan de table
 * (tableNumber null = désassigner tous les membres).
 * `tableNumber` doit référencer une table EXISTANTE du tenant : la vérification
 * d'existence est faite dans l'action (contrainte applicative, pas de FK).
 */
export const householdMoveSchema = z.object({
  householdId: z.string().cuid("Identifiant de foyer invalide."),
  tableNumber: z
    .number("Le numéro de table doit être un nombre.")
    .int()
    .min(1, "Le numéro de table doit être au moins 1.")
    .max(30, "Le numéro de table ne peut pas dépasser 30.")
    .nullable(),
});

/** Message envoyé à l'agent IA. */
export const chatMessageSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Votre message est vide.")
    .max(2000, "Le message ne peut pas dépasser 2000 caractères."),
});

/* ------------------------------------------------------------------ */
/* Espace Gestionnaire — paramètres, programme, publication (Phase 3)   */
/* ------------------------------------------------------------------ */

/**
 * Numéro WhatsApp : accepte les formats "manuels" usuels (+243 810 000 000,
 * 0810 000 000) puis normalise en digits internationaux (wa.me). Le code pays
 * est requis : 8 à 15 chiffres après nettoyage (recommandation E.164).
 */
export const whatsappContactSchema = z
  .string()
  .trim()
  .max(25, "Le numéro ne peut pas dépasser 25 caractères.")
  .refine((value) => {
    const digits = value.replace(/[^\d]/g, "");
    return /^\+?[\d\s().-]{8,25}$/.test(value) && digits.length >= 8 && digits.length <= 15;
  }, "Numéro invalide : indicatif pays + 8 à 15 chiffres (ex. +243 810 000 000).")
  .transform((value) => value.replace(/[^\d]/g, ""));

/** Lien de carte (Google Maps ou équivalent) — URL http(s) stricte. */
export const mapUrlSchema = z
  .url("Lien de carte invalide (URL complète attendue).")
  .max(600, "Le lien ne peut pas dépasser 600 caractères.")
  .refine(
    (value) => value.startsWith("https://") || value.startsWith("http://"),
    "Le lien doit commencer par https://"
  );

/**
 * Paramètres du mariage (formulaire de l'Espace Gestionnaire).
 * Les chaînes vides sont normalisées en null (champ effacé) côté route.
 */
export const updateWeddingSettingsSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Le nom du mariage doit contenir au moins 2 caractères.")
    .max(120, "Le nom ne peut pas dépasser 120 caractères."),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide (format attendu : aaaa-mm-jj).")
    .nullable(),
  venueName: z
    .string()
    .trim()
    .max(120, "Le nom du lieu ne peut pas dépasser 120 caractères.")
    .nullable(),
  location: z
    .string()
    .trim()
    .max(160, "L'adresse ne peut pas dépasser 160 caractères.")
    .nullable(),
  mapUrl: mapUrlSchema.nullable(),
  whatsappContact: whatsappContactSchema.nullable(),
});

/** Bouton Publier / Dépublier de l'Espace Gestionnaire. */
export const publishActionSchema = z.object({
  action: z.enum(["publish", "unpublish"], {
    message: "Action de publication invalide.",
  }),
});

/** Création / édition d'un événement de programme (timeline). */
export const programEventSchema = z.object({
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Heure invalide (format attendu : hh:mm)."),
  title: z
    .string()
    .trim()
    .min(2, "Le titre doit contenir au moins 2 caractères.")
    .max(100, "Le titre ne peut pas dépasser 100 caractères."),
  description: z
    .string()
    .trim()
    .max(400, "La description ne peut pas dépasser 400 caractères.")
    .optional()
    .nullable(),
});

export const programEventUpdateSchema = programEventSchema.partial();

/* ------------------------------------------------------------------ */
/* Super Admin — back-office plateforme                                 */
/* ------------------------------------------------------------------ */

const managerFields = {
  managerEmail: z
    .email("Adresse email du gestionnaire invalide.")
    .max(160),
  managerName: z
    .string()
    .trim()
    .min(2, "Le nom du gestionnaire doit contenir au moins 2 caractères.")
    .max(80, "Le nom ne peut pas dépasser 80 caractères.")
    .optional()
    .nullable(),
  /**
   * Mot de passe temporaire du compte créé. S'il est omis, un mot de passe
   * fort est généré côté serveur et retourné UNE SEULE fois au Super Admin.
   */
  managerPassword: z
    .string()
    .min(8, "Le mot de passe doit contenir au moins 8 caractères.")
    .max(72, "Le mot de passe ne peut pas dépasser 72 caractères.")
    .optional()
    .nullable(),
} satisfies z.ZodRawShape;

/** (Super Admin) Création d'un mariage + délégation à un gestionnaire. */
export const adminCreateWeddingSchema = createWeddingSchema.extend(managerFields);

/** (Super Admin) Réassignation du gestionnaire d'un mariage existant. */
export const adminAssignManagerSchema = z.object(managerFields);

/** (Super Admin) Modération : suspendre ou réactiver un mariage. */
export const adminWeddingStatusSchema = z.object({
  action: z.enum(["suspend", "reactivate"], {
    message: "Action de modération invalide.",
  }),
});

/**
 * Réponse RSVP d'un invité (portail public, sans compte).
 * Le couple (slug, token) est validé dans la route avant application.
 */
export const rsvpUpdateSchema = z.object({
  rsvpStatus: z.enum(["confirmed", "declined", "maybe"], {
    message: "Choisissez une réponse valide.",
  }),
  dietaryReqs: z
    .string()
    .trim()
    .max(400, "Le message ne peut pas dépasser 400 caractères.")
    .optional()
    .nullable(),
});

/* ------------------------------------------------------------------ */
/* Phase 5 — Recherche publique d'invitation (findGuestByName)         */
/* ------------------------------------------------------------------ */

/**
 * Recherche d'invitation par nom sur le site public /m/[slug].
 * Longueur minimale de 2 caractères : freine l'énumération des invités
 * (associée au rate-limit serveur strict par IP).
 */
export const guestSearchSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Saisissez au moins 2 caractères.")
    .max(80, "La recherche ne peut pas dépasser 80 caractères."),
});

export type GuestSearchInput = z.infer<typeof guestSearchSchema>;

export type CreateWeddingInput = z.infer<typeof createWeddingSchema>;
export type ChatMessageInput = z.infer<typeof chatMessageSchema>;
export type AdminCreateWeddingInput = z.infer<typeof adminCreateWeddingSchema>;
export type AdminAssignManagerInput = z.infer<typeof adminAssignManagerSchema>;
export type UpdateWeddingSettingsInput = z.infer<typeof updateWeddingSettingsSchema>;
export type ProgramEventInput = z.infer<typeof programEventSchema>;
export type ProgramEventUpdateInput = z.infer<typeof programEventUpdateSchema>;
export type HouseholdCreateInput = z.infer<typeof householdCreateSchema>;
export type HouseholdMoveInput = z.infer<typeof householdMoveSchema>;
export type GuestAddInput = z.infer<typeof guestAddSchema>;

/** Transforme une ZodError en map champ -> message (première erreur par champ). */
export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    if (!fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  return fieldErrors;
}
