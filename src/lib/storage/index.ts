/**
 * AE WEDDINGS — Abstraction de stockage des fichiers (Étape 5)
 *
 * Objectif : pouvoir basculer le stockage des médias du disque local
 * (`uploads/`) vers MinIO/S3 en production SANS refactoriser le code —
 * le choix se fait par variable d'environnement.
 *
 *   STORAGE_PROVIDER=local   → LocalStorageProvider  (défaut, comportement
 *                              historique : fs dans uploads/{weddingId}/)
 *   STORAGE_PROVIDER=s3      → S3StorageProvider     (stub prêt pour MinIO /
 *                              AWS S3 — cf. docs/DEPLOY-VPS.md §7)
 *
 * CONVENTION DE CHEMIN DE STOCKAGE (`path`) : chemin RELATIF sans slash
 * initial, format `{weddingId}/{mediaId}.webp`. AUCUNE entrée utilisateur
 * n'y entre (weddingId et mediaId sont des identifiants générés côté
 * serveur) — les providers se protègent malgré tout contre la traversée
 * de répertoires (guard `..`).
 *
 * SERVAGE : le provider LOCAL retourne des URLs `/api/media/{mediaId}` —
 * la route applique la politique de visibilité (publié OU membre du
 * tenant, équivalent RLS). Avec le provider S3, `getUrl()` retourne l'URL
 * objet directement (bucket privé recommandé, cf. DEPLOY-VPS §7.2) et la
 * route `/api/media/{mediaId}` redirige vers cette URL.
 *
 * NON-RÉGRESSION : en `local`, l'URL stockée en base reste EXACTEMENT
 * `/api/media/{mediaId}` — le schéma de données et le front ne changent pas.
 */

import { LocalStorageProvider } from "./local";
import { S3StorageProvider } from "./s3";

export interface StorageProvider {
  /** Identifiant du provider ("local" | "s3") — utilisé par les routes
   *  pour adapter le servage (lecture fs locale vs redirection S3). */
  readonly id: "local" | "s3";

  /**
   * Écrit le fichier et retourne l'URL servable à stocker en base.
   * @param file Contenu binaire complet (Buffer).
   * @param path Chemin de stockage relatif (`{weddingId}/{mediaId}.webp`).
   * @param contentType Type MIME du fichier (utilisé par les providers objet).
   */
  upload(file: Buffer, path: string, contentType: string): Promise<string>;

  /** Supprime l'objet (best effort : une absence ne doit pas bloquer une
   *  suppression DB — le provider local utilise force: true). */
  delete(path: string): Promise<void>;

  /** URL servable du fichier (sans accès réseau : construction pure). */
  getUrl(path: string): string;
}

/**
 * Factory : lit `process.env.STORAGE_PROVIDER` à CHAQUE appel (pas de cache
 * — facilité de test ; le coût de construction est négligeable).
 * Valeur inconnue → erreur explicite immédiate (fail-fast, jamais de
 * bascule silencieuse vers un provider non souhaité).
 * @throws Error si STORAGE_PROVIDER est invalide ou si la configuration S3
 *         est incomplète.
 */
export function getStorageProvider(): StorageProvider {
  const kind = (process.env.STORAGE_PROVIDER ?? "local").trim().toLowerCase();

  if (kind === "local") {
    return new LocalStorageProvider();
  }
  if (kind === "s3") {
    return new S3StorageProvider({
      endpoint: process.env.S3_ENDPOINT,
      bucket: process.env.S3_BUCKET,
      accessKey: process.env.S3_ACCESS_KEY,
      secretKey: process.env.S3_SECRET_KEY,
    });
  }
  throw new Error(
    `STORAGE_PROVIDER invalide : "${kind}". Valeurs acceptées : "local" (défaut) | "s3".`
  );
}
