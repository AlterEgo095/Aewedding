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

/** Message envoyé à l'agent IA. */
export const chatMessageSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Votre message est vide.")
    .max(2000, "Le message ne peut pas dépasser 2000 caractères."),
});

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

export type CreateWeddingInput = z.infer<typeof createWeddingSchema>;
export type ChatMessageInput = z.infer<typeof chatMessageSchema>;
export type AdminCreateWeddingInput = z.infer<typeof adminCreateWeddingSchema>;
export type AdminAssignManagerInput = z.infer<typeof adminAssignManagerSchema>;

/** Transforme une ZodError en map champ -> message (première erreur par champ). */
export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    if (!fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  return fieldErrors;
}
