/**
 * AE WEDDINGS — Types partagés client / serveur
 *
 * Contrat unique entre les route handlers (src/app/api/**) et
 * l'interface du dashboard (src/components/dashboard/**).
 */

/* ------------------------------------------------------------------ */
/* Thème du mariage (JSON sérialisé dans Wedding.themeConfig)          */
/* ------------------------------------------------------------------ */

export type ThemePalette = {
  /** Couleur principale (or par défaut) — format hex "#rrggbb". */
  primary: string;
  /** Couleur de fond du visuel d'invitation. */
  background: string;
  /** Couleur d'accent secondaire. */
  accent: string;
};

export type ThemeTypography = {
  /** Police des titres (ex. "Cinzel", "Playfair Display"). */
  display: string;
  /** Police du texte courant (ex. "Inter", "Cormorant Garamond"). */
  body: string;
};

export type ThemeConfig = {
  vibe: string;
  palette: ThemePalette;
  typography: ThemeTypography;
  description?: string;
};

/* ------------------------------------------------------------------ */
/* DTOs renvoyés par l'API (jamais de passwordHash ni de données       */
/* d'autres tenants : tout passe par le garde multi-tenant).           */
/* ------------------------------------------------------------------ */

export type WeddingDTO = {
  id: string;
  name: string;
  slug: string;
  date: string | null;
  location: string | null;
  /** Nom de la salle / du lieu de réception (Phase 3 — paramètres). */
  venueName: string | null;
  /** Lien de carte (Google Maps iframe / share URL). */
  mapUrl: string | null;
  /** Numéro WhatsApp au format international digits (ex. "243810000000"). */
  whatsappContact: string | null;
  /** Cycle de vie du site public : "draft" | "published". */
  status: "draft" | "published";
  /** Date de suspension (modération Super Admin) — null si actif. */
  suspendedAt: string | null;
  /** Média de couverture du Hero (id + URL de service /api/media/{id}). */
  coverMediaId: string | null;
  /** URL prête à l'emploi de la couverture (optionnel : si chargée). */
  coverMediaUrl?: string | null;
  themeConfig: ThemeConfig | null;
  /** Notes générales du programme (rédigées via l'outil IA updateWeddingText). */
  programNotes: string | null;
  createdAt: string;
  updatedAt: string;
  /** Compteurs optionnels (liste du sidebar / dashboard). */
  guestsCount?: number;
  invitationsCount?: number;
};

/**
 * Média de la galerie (Phase 3 — upload gestionnaire, Phase 4 — Masonry).
 * Les fichiers sont convertis en WebP côté serveur (sharp) puis servis
 * via /api/media/{id} — jamais de chemin disque exposé.
 */
export type MediaDTO = {
  id: string;
  url: string;
  fileName: string;
  mimeType: string;
  fileSize: number | null;
  width: number | null;
  height: number | null;
  sortOrder: number;
  /** true si ce média est la couverture actuelle du mariage. */
  isCover: boolean;
  createdAt: string;
};

/** Événement du programme (timeline du site public). */
export type ProgramEventDTO = {
  id: string;
  /** "HH:mm" — l'affichage public trie sur ce champ. */
  time: string;
  title: string;
  description: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

/**
 * Table de réception du plan de table (Phase 7 — Organisation & Pilotage).
 * `number` est unique par mariage et référencé logiquement par
 * Guest.tableNumber (aucun FK : un invité peut rester non placé).
 */
export type TableDTO = {
  id: string;
  number: number;
  label: string | null;
  capacity: number;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

/** État complet de l'Espace Gestionnaire (page /dashboard/[weddingId]). */
export type ManagerSnapshot = {
  wedding: WeddingDTO;
  guests: GuestDTO[];
  media: MediaDTO[];
  program: ProgramEventDTO[];
  /** Plan de table (Phase 7) — tables de réception du mariage. */
  tables: TableDTO[];
};

export type GuestDTO = {
  id: string;
  name: string;
  email: string | null;
  rsvpStatus: "pending" | "confirmed" | "declined" | "maybe";
  tableNumber: number | null;
  dietaryReqs: string | null;
  guestToken: string;
  emailSentAt: string | null;
  createdAt: string;
  /* ---------------------------------------------------------------- */
  /* Phase 7.5-4a — champs foyer, STRICTEMENT ADDITIFS (optionnels) :   */
  /* remplis par toGuestDTO quand présents sur l'enregistrement Prisma. */
  /* Le portail public continue d'utiliser PortalGuestDTO — zéro        */
  /* régression sur les payloads existants.                             */
  /* ---------------------------------------------------------------- */
  /** Contact principal du foyer (destinataire des emails). */
  isPrimary?: boolean;
  /** Membre enfant (menu enfant, chaise haute, garde). */
  isChild?: boolean;
  /** Âge déclaré (logistique) — null si non renseigné ou adulte. */
  age?: number | null;
};

/* ------------------------------------------------------------------ */
/* Phase 7.5 — Foyers (Households) : regroupement des invités          */
/* ------------------------------------------------------------------ */

/**
 * Statut RSVP AGRÉGÉ d'un foyer — TOUJOURS calculé à la volée (invariant
 * Phase 7.5 : aucune colonne en base, la source de vérité reste
 * Guest.rsvpStatus).
 *  · all_confirmed  → tous les membres confirmés
 *  · all_declined   → tous les membres déclinés
 *  · none_confirmed → aucun membre confirmé (pending / maybe / sans réponse)
 *  · partial        → certains confirmés, d'autres non
 */
export type HouseholdRsvpStatus =
  | "all_confirmed"
  | "partial"
  | "none_confirmed"
  | "all_declined";

/**
 * Foyer du mariage (Phase 7.5) — unité d'affichage du dashboard et unité de
 * placement du plan de table. `guests` suit l'ordre chronologique de
 * création : le membre principal (`isPrimary`) est créé en premier.
 */
export type HouseholdDTO = {
  id: string;
  name: string;
  email: string | null;
  guests: GuestDTO[];
  rsvpStatus: HouseholdRsvpStatus;
  createdAt: string;
};

/**
 * Résumé RSVP agrégé d'un foyer (getHouseholdRsvpStatus) — calculé À LA
 * VOLÉE à chaque appel (invariant : jamais stocké en base). « maybe » est
 * compté comme une absence de réponse (pending).
 */
export type HouseholdRsvpSummary = {
  status: HouseholdRsvpStatus;
  confirmedCount: number;
  pendingCount: number;
  declinedCount: number;
  totalCount: number;
};

/**
 * Charge utile de GET /api/weddings/[weddingId]/households (Phase 7.5-4a) —
 * lecture bulk en 2 requêtes plates (zéro N+1) : les foyers du mariage
 * (RSVP agrégé calculé à la volée) + les invités non regroupés.
 */
export type HouseholdsResponse = {
  /** Foyers du mariage, triés par nom (ordre alphabétique). */
  households: HouseholdDTO[];
  /** Invités sans foyer (householdId null) — conservés, jamais perdus. */
  orphans: GuestDTO[];
};

export type InvitationDTO = {
  id: string;
  title: string;
  htmlContent: string;
  designMeta: string | null;
  isPrimary: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AiMessageDTO = {
  id: string;
  /** "user" | "assistant" | "tool" */
  role: "user" | "assistant" | "tool";
  content: string;
  toolName: string | null;
  createdAt: string;
};

/** Snapshot complet d'un tenant — renvoyé après chaque mutation. */
export type WeddingSnapshot = {
  wedding: WeddingDTO;
  guests: GuestDTO[];
  invitations: InvitationDTO[];
};

/* ------------------------------------------------------------------ */
/* Charge utile des requêtes                                           */
/* ------------------------------------------------------------------ */

export type CreateWeddingInput = {
  name: string;
  date?: string | null;
  location?: string | null;
};

export type AddGuestsInput = {
  guests: { name: string; email?: string | null }[];
};

/* ------------------------------------------------------------------ */
/* Phase 7 — Organisation & Pilotage : plan de table, import/export     */
/* ------------------------------------------------------------------ */

/** Édition d'un invité (table, régime, identité, RSVP) via PATCH. */
export type UpdateGuestInput = {
  name?: string;
  email?: string | null;
  rsvpStatus?: GuestDTO["rsvpStatus"];
  /** Numéro de table existant du mariage, ou null pour libérer l'invité. */
  tableNumber?: number | null;
  dietaryReqs?: string | null;
};

/** Import CSV d'invités — parsing client, validation serveur (max 200). */
export type ImportGuestsInput = {
  guests: {
    name: string;
    email?: string | null;
    tableNumber?: number | null;
    dietaryReqs?: string | null;
  }[];
};

export type ImportGuestsResponse = {
  /** Liste complète à jour du tenant (facilite la synchronisation UI). */
  guests: GuestDTO[];
  /** Nombre d'invités réellement créés. */
  created: number;
  /** Doublons ignorés (nom normalisé déjà présent) — accorde l'UI au serveur. */
  skipped: { name: string }[];
};

/** Création d'une table de réception (numéro auto si omis). */
export type CreateWeddingTableInput = {
  number?: number;
  label?: string | null;
  capacity?: number;
};

export type UpdateWeddingTableInput = {
  number?: number;
  label?: string | null;
  capacity?: number;
};

export type ChatResponse = {
  /** Messages nouvellement persistés (dans l'ordre chronologique). */
  messages: AiMessageDTO[];
  /** État à jour du tenant après exécution des outils. */
  snapshot: WeddingSnapshot;
};

/* ------------------------------------------------------------------ */
/* Phase 6 — Studio IA : protocole de streaming SSE de /api/chat       */
/*                                                                     */
/* Séquence type : message(user) → stage(analyse) → [stage(outil) →    */
/* message(tool)] → stage(redaction) → token* → message(assistant) →   */
/* snapshot → done. En cas d'erreur : error (stream terminé).          */
/* ------------------------------------------------------------------ */

export type AiStage = {
  /** Clé technique : "analyse" | "outil" | "redaction". */
  key: string;
  /** Libellé affiché (« L'IA rédige… »). */
  label: string;
};

export type AiSnapshotEvent = {
  snapshot: WeddingSnapshot;
  /** Incrémenté après chaque mutation → clé de remontage de l'iframe. */
  previewVersion: number;
};

/* ------------------------------------------------------------------ */
/* Back-office Super Admin (périmètre plateforme, garde super_admin)   */
/* ------------------------------------------------------------------ */

export type AdminWeddingDTO = {
  id: string;
  name: string;
  slug: string;
  date: string | null;
  location: string | null;
  /** "draft" | "published" — cycle de vie du site public. */
  status: string;
  /** Date de suspension (modération) — null si actif. */
  suspendedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Gestionnaire désigné (weddings.owner_id). */
  manager: { id: string; email: string; name: string | null } | null;
  /** false si l'accès du gestionnaire a été révoqué (plus de membership). */
  managerActive: boolean;
  guestsCount?: number;
  mediaCount?: number;
  programCount?: number;
};

/** Informations de délégation retournées à la création/réassignation. */
export type AdminManagerInfo = {
  id: string;
  email: string;
  name: string | null;
  /** Mot de passe temporaire — retourné UNE SEULE fois, jamais stocké en clair. */
  temporaryPassword: string | null;
  /** true si le compte gestionnaire vient d'être créé. */
  accountCreated: boolean;
};

/* ------------------------------------------------------------------ */
/* Espace Gestionnaire — charges utiles des mutations Phase 3           */
/* ------------------------------------------------------------------ */

export type PublishResponse = {
  wedding: WeddingDTO;
  /** URL publique du site : /m/{slug}. */
  publicUrl: string;
  /** true si l'action vient de rendre le site visible. */
  published: boolean;
};

export type MediaUploadResponse = {
  media: MediaDTO;
  /** true si le média uploadé est devenu la couverture (1re image). */
  becameCover: boolean;
};

/* ------------------------------------------------------------------ */
/* Portail invité public (aucune donnée sensible : ni email ni token   */
/* renvoyés, le token est déjà dans l'URL)                             */
/* ------------------------------------------------------------------ */

export type PortalWeddingDTO = {
  /** Identifiant technique (usage interne : clés React, pas de salon RT). */
  id: string;
  name: string;
  slug: string;
  date: string | null;
  location: string | null;
};

export type PortalGuestDTO = {
  /** Identifiant technique (non sensible) — sert à filtrer les événements RT. */
  id: string;
  name: string;
  rsvpStatus: GuestDTO["rsvpStatus"];
  dietaryReqs: string | null;
};

export type PortalResponse = {
  wedding: PortalWeddingDTO;
  guest: PortalGuestDTO;
};

/* ------------------------------------------------------------------ */
/* Phase 5 — Recherche publique d'invitation (findGuestByName)         */
/*                                                                     */
/* Confidentialité : chaque correspondance n'expose QUE le nom de      */
/* l'invité et l'URL de SON invitation (le guestToken y est la clé     */
/* d'accès). Jamais d'email, de statut RSVP ni de numéro de table.     */
/* ------------------------------------------------------------------ */

export type GuestLookupMatch = {
  name: string;
  /** Chemin relatif de l'invitation personnelle : /m/{slug}/invitation/{token}. */
  invitationUrl: string;
};

export type GuestLookupResponse = {
  matches: GuestLookupMatch[];
};

/* ------------------------------------------------------------------ */
/* Événements temps réel (Socket.IO)                                   */
/*                                                                     */
/* Modèle de salons à capacité :                                       */
/*   - dashboard -> salon `wedding:{id}` (id jamais public)            */
/*   - portail   -> salon `guest:{token}` (token = capacité)           */
/* Payloads MINIMAUX : jamais d'email, de guestToken ni de données     */
/* d'autres invités dans un événement diffusé.                         */
/* ------------------------------------------------------------------ */

/** Tranche d'invité diffusée en temps réel (sans email ni token). */
export type RealtimeGuestPayload = {
  id: string;
  name: string;
  rsvpStatus: GuestDTO["rsvpStatus"];
  dietaryReqs: string | null;
};

export type RealtimeRsvpEvent = {
  guest: RealtimeGuestPayload;
};

export type RealtimeInvitationEvent = {
  invitation: InvitationDTO;
};
