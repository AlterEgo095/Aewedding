import type { StorageProvider } from "./index";

/**
 * AE WEDDINGS — Provider de stockage S3 (STUB, Étape 5)
 *
 * Prêt pour MinIO / AWS S3 / tout endpoint compatible S3 : activé par
 * `STORAGE_PROVIDER=s3` et configuré par S3_ENDPOINT, S3_BUCKET,
 * S3_ACCESS_KEY, S3_SECRET_KEY (cf. docs/DEPLOY-VPS.md §7.2 pour le
 * conteneur MinIO et le docker-compose).
 *
 * ÉTAT ACTUEL : STUB VOLONTAIRE. Les méthodes réseau (upload/delete) lèvent
 * une erreur EXPLICITE plutôt qu'une implémentation silencieusement
 * incorrecte. L'activation en production exige :
 *   1. `bun add @aws-sdk/client-s3` ;
 *   2. implémenter upload/delete via PutObjectCommand / DeleteObjectCommand
 *      avec S3Client({ region?, endpoint: S3_ENDPOINT, forcePathStyle: true
 *      (MinIO), credentials: { accessKeyId, secretAccessKey } }) ;
 *   3. getUrl() ci-dessous est déjà fonctionnelle (URL objet MinIO).
 *
 * getUrl est DÉJÀ opérationnelle : la route de servage `/api/media/{id}`
 * redirige (302) vers cette URL quand le provider actif est s3 — la bascule
 * n'impose donc aucune modification du front ni de la base.
 */

export type S3StorageConfig = {
  endpoint?: string;
  bucket?: string;
  accessKey?: string;
  secretKey?: string;
};

export class S3StorageProvider implements StorageProvider {
  readonly id = "s3" as const;

  private readonly endpoint: string;
  private readonly bucket: string;

  constructor(config: S3StorageConfig) {
    if (!config.endpoint || !config.bucket) {
      throw new Error(
        "STORAGE_PROVIDER=s3 exige S3_ENDPOINT et S3_BUCKET (cf. docs/DEPLOY-VPS.md §7)."
      );
    }
    this.endpoint = config.endpoint.replace(/\/+$/, "");
    this.bucket = config.bucket.replace(/^\/+|\/+$/g, "");
  }

  async upload(
    _file: Buffer,
    _storagePath: string,
    _contentType: string
  ): Promise<string> {
    throw new Error(
      "S3StorageProvider est un stub : installer @aws-sdk/client-s3 et implémenter upload() (cf. docs/DEPLOY-VPS.md §7)."
    );
  }

  async delete(_storagePath: string): Promise<void> {
    throw new Error(
      "S3StorageProvider est un stub : installer @aws-sdk/client-s3 et implémenter delete() (cf. docs/DEPLOY-VPS.md §7)."
    );
  }

  /**
   * URL objet directe (style path MinIO/S3 : endpoint/bucket/key).
   * Le bucket reste PRIVÉ recommandé : les URLs servies sont celles
   * consenties par la politique du bucket (pré-signées à l'avenir).
   */
  getUrl(storagePath: string): string {
    return `${this.endpoint}/${this.bucket}/${storagePath.replace(/^\/+/, "")}`;
  }
}
