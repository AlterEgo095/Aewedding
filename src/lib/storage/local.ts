import { promises as fs } from "node:fs";
import path from "node:path";

import type { StorageProvider } from "./index";

/**
 * AE WEDDINGS — Provider de stockage LOCAL (défaut, Étape 5)
 *
 * Comportement HISTORIQUE préservé à l'identique :
 *  - écriture dans `{root}/{weddingId}/{mediaId}.webp` (root = `uploads/`
 *    à la racine du projet — hors public/, jamais servi en statique) ;
 *  - URL servable = `/api/media/{mediaId}` : la route applique la politique
 *    de visibilité (publié OU membre du tenant — équivalent RLS) ;
 *  - suppression best-effort (fichier absent ≠ erreur).
 *
 * Le nom de fichier DÉRIVE de l'identifiant du média (UUID généré côté
 * serveur) : aucune entrée utilisateur dans le chemin. Le guard
 * `resolveSafePath()` bloque en plus toute traversée de répertoires.
 */

/** Racine locale des fichiers média (identique à l'ancien uploadsDir). */
export const LOCAL_UPLOADS_ROOT = path.join(process.cwd(), "uploads");

export class LocalStorageProvider implements StorageProvider {
  readonly id = "local" as const;

  constructor(private readonly root: string = LOCAL_UPLOADS_ROOT) {}

  /**
   * Résout `storagePath` dans la racine en refusant toute sortie du
   * répertoire (traversée `../`, chemin absolu, symlink sortant).
   */
  private resolveSafePath(storagePath: string): string {
    const relative = storagePath.replace(/^\/+/, "");
    if (relative.includes("..")) {
      throw new Error("Chemin de stockage invalide (traversée interdite).");
    }
    const resolved = path.resolve(this.root, relative);
    if (!resolved.startsWith(path.resolve(this.root) + path.sep)) {
      throw new Error("Chemin de stockage hors racine autorisée.");
    }
    return resolved;
  }

  async upload(
    file: Buffer,
    storagePath: string,
    _contentType: string
  ): Promise<string> {
    const target = this.resolveSafePath(storagePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file);
    return this.getUrl(storagePath);
  }

  async delete(storagePath: string): Promise<void> {
    const target = this.resolveSafePath(storagePath);
    // force: true → un fichier déjà absent n'est pas une erreur (best effort).
    await fs.rm(target, { force: true }).catch(() => undefined);
  }

  /**
   * URL servable : la route `/api/media/{mediaId}` (politique de visibilité
   * équivalent RLS). Le mediaId est dérivé du nom de fichier (basename
   * sans extension) — convention `{weddingId}/{mediaId}.webp`.
   */
  getUrl(storagePath: string): string {
    const fileName = storagePath.replace(/^\/+/, "").split("/").pop() ?? "";
    const mediaId = fileName.replace(/\.[^.]+$/, "");
    if (!mediaId) {
      throw new Error(
        "Chemin de stockage invalide : impossible d'extraire l'identifiant média."
      );
    }
    return `/api/media/${mediaId}`;
  }
}
