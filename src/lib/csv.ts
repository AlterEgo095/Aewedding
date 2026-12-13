/**
 * AE WEDDINGS — Générateur CSV (Phase 7 — export global, 7.5-4b — export foyer)
 *
 * La logique CSV (échappement, séparateur `;`, BOM UTF-8 pour Excel FR,
 * labels RSVP) vit ICI en un point unique : l'export global des invités
 * (src/app/api/weddings/[weddingId]/guests/export) et l'export par foyer
 * (src/app/api/weddings/[weddingId]/households/[householdId]/export) la
 * réutilisent tous les deux — la duplication est interdite (règle 7.5-4b).
 *
 * Format : BOM UTF-8 en tête, séparateur `;` (Excel FR), lignes séparées
 * par CRLF, terminées par un CRLF final.
 */

/** Libellés RSVP français — source de vérité partagée des exports. */
export const RSVP_LABELS: Record<string, string> = {
  pending: "En attente",
  confirmed: "Confirmé",
  maybe: "Peut-être",
  declined: "Décliné",
};

/** Échappe une valeur CSV : quotes doublées, guillemets si séparateur/retour. */
export function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  if (raw === "") return "";
  if (/[;"\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

/**
 * Assemble le CSV final : BOM UTF-8 (Excel FR reconnaît l'encodage et le
 * séparateur `;`), lignes CRLF, CRLF final — byte-identique au format
 * historique de l'export global Phase 7.
 */
export function buildCsv(header: string[], rows: string[][]): string {
  const lines = [header, ...rows].map((cells) => cells.join(";"));
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

/**
 * Slug DÉTERMINISTE pour un nom de fichier (contrairement à slugify() de
 * tenancy.ts qui ajoute un suffixe aléatoire — utile pour un slug public
 * unique, inadapté à un nom de pièce jointe reproductible).
 * "Famille Dupont" → "famille-dupont".
 */
export function slugifyFilename(text: string): string {
  const base = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 48);
  return base || "foyer";
}
