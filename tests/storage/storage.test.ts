/**
 * AE WEDDINGS — Tests de l'abstraction de stockage (Étape 5)
 *
 * Couverture :
 *  - LocalStorageProvider : upload écrit réellement le fichier, getUrl
 *    retourne la route servable HISTORIQUE `/api/media/{mediaId}`
 *    (non-régression du schéma de données), delete supprime, guard
 *    traversée de répertoires ;
 *  - getStorageProvider : défaut `local`, bascule `s3` par variable
 *    d'environnement, fail-fast sur config incomplète ou valeur inconnue ;
 *  - S3StorageProvider (stub) : getUrl fonctionnelle (endpoint/bucket/key),
 *    upload/delete lèvent une erreur explicite.
 *
 * Aucune base de données : le provider local travaille dans un répertoire
 * temporaire (os.tmpdir) nettoyé après les tests.
 */

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { getStorageProvider } from "@/lib/storage";
import { LocalStorageProvider } from "@/lib/storage/local";
import { S3StorageProvider } from "@/lib/storage/s3";

let tempRoot: string;

beforeAll(async () => {
  tempRoot = await mkdtemp(path.join(tmpdir(), "ae-storage-test-"));
});

afterAll(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe("LocalStorageProvider — comportement historique préservé", () => {
  const provider = () => new LocalStorageProvider(tempRoot);

  test("upload écrit le fichier et retourne l'URL servable /api/media/{id}", async () => {
    const url = await provider().upload(
      Buffer.from("contenu-webp-factice"),
      "wed-123/media-abc.webp",
      "image/webp"
    );
    // NON-RÉGRESSION : l'URL stockée en base reste EXACTEMENT l'ancienne.
    expect(url).toBe("/api/media/media-abc");
    const written = await readFile(
      path.join(tempRoot, "wed-123", "media-abc.webp")
    );
    expect(written.toString()).toBe("contenu-webp-factice");
  });

  test("upload crée récursivement le dossier du tenant", async () => {
    await provider().upload(
      Buffer.from("x"),
      "wed-nouveau/sous-dossier/img.webp",
      "image/webp"
    );
    const written = await readFile(
      path.join(tempRoot, "wed-nouveau", "sous-dossier", "img.webp")
    );
    expect(written.byteLength).toBe(1);
  });

  test("delete supprime le fichier (et tolère une absence)", async () => {
    await provider().upload(Buffer.from("x"), "wed-123/img-del.webp", "image/webp");
    await provider().delete("wed-123/img-del.webp");
    await expect(
      readFile(path.join(tempRoot, "wed-123", "img-del.webp"))
    ).rejects.toThrow();
    // Best effort : supprimer un fichier absent ne lève PAS.
    await expect(provider().delete("wed-123/img-absent.webp")).resolves.toBeUndefined();
  });

  test("getUrl dérive l'identifiant média du nom de fichier", () => {
    expect(provider().getUrl("wed-123/img-42.webp")).toBe("/api/media/img-42");
    expect(provider().getUrl("/wed-123/avec-slash.webp")).toBe(
      "/api/media/avec-slash"
    );
  });

  test("guard traversée de répertoires : '..' est refusé", async () => {
    await expect(
      provider().upload(Buffer.from("x"), "../fugitif.webp", "image/webp")
    ).rejects.toThrow(/traversée/);
    await expect(provider().delete("wed-123/../../etc/passwd")).rejects.toThrow(
      /traversée/
    );
  });
});

describe("getStorageProvider — factory par variable d'environnement", () => {
  test("défaut (STORAGE_PROVIDER unset) → provider LOCAL", () => {
    vi.unstubAllEnvs();
    delete process.env.STORAGE_PROVIDER;
    const provider = getStorageProvider();
    expect(provider.id).toBe("local");
    expect(provider).toBeInstanceOf(LocalStorageProvider);
  });

  test("STORAGE_PROVIDER=s3 (config complète) → provider S3", () => {
    vi.stubEnv("STORAGE_PROVIDER", "s3");
    vi.stubEnv("S3_ENDPOINT", "http://minio:9000");
    vi.stubEnv("S3_BUCKET", "ae-weddings-media");
    const provider = getStorageProvider();
    expect(provider.id).toBe("s3");
    expect(provider).toBeInstanceOf(S3StorageProvider);
  });

  test("STORAGE_PROVIDER insensible à la casse et aux espaces", () => {
    vi.stubEnv("STORAGE_PROVIDER", "  Local ");
    expect(getStorageProvider().id).toBe("local");
    vi.stubEnv("STORAGE_PROVIDER", "S3");
    vi.stubEnv("S3_ENDPOINT", "http://minio:9000");
    vi.stubEnv("S3_BUCKET", "b");
    expect(getStorageProvider().id).toBe("s3");
  });

  test("fail-fast : s3 sans S3_BUCKET lève une erreur explicite", () => {
    vi.stubEnv("STORAGE_PROVIDER", "s3");
    vi.stubEnv("S3_ENDPOINT", "http://minio:9000");
    delete process.env.S3_BUCKET;
    expect(() => getStorageProvider()).toThrow(/S3_BUCKET/);
  });

  test("fail-fast : valeur inconnue lève une erreur (jamais de bascule silencieuse)", () => {
    vi.stubEnv("STORAGE_PROVIDER", "azure-blob");
    expect(() => getStorageProvider()).toThrow(/STORAGE_PROVIDER/);
  });

  test("nettoyage des stubs d'environnement", () => {
    vi.unstubAllEnvs();
    delete process.env.STORAGE_PROVIDER;
    delete process.env.S3_ENDPOINT;
    delete process.env.S3_BUCKET;
  });
});

describe("S3StorageProvider — stub prêt pour MinIO/S3", () => {
  test("getUrl construit l'URL objet endpoint/bucket/key (style path MinIO)", () => {
    const provider = new S3StorageProvider({
      endpoint: "http://minio:9000/",
      bucket: "ae-weddings-media",
    });
    expect(provider.getUrl("wed-123/media-abc.webp")).toBe(
      "http://minio:9000/ae-weddings-media/wed-123/media-abc.webp"
    );
  });

  test("upload/delete lèvent une erreur EXPLICITE (stub volontaire)", async () => {
    const provider = new S3StorageProvider({
      endpoint: "http://minio:9000",
      bucket: "b",
    });
    await expect(
      provider.upload(Buffer.from("x"), "a/b.webp", "image/webp")
    ).rejects.toThrow(/stub/);
    await expect(provider.delete("a/b.webp")).rejects.toThrow(/stub/);
  });

  test("config incomplète : erreur claire sur la variable manquante", () => {
    expect(() => new S3StorageProvider({ endpoint: "http://minio:9000" })).toThrow(
      /S3_BUCKET/
    );
    expect(() => new S3StorageProvider({ bucket: "b" })).toThrow(/S3_ENDPOINT/);
  });
});
