/**
 * ÉTAPE 3 — CAS 2/4 : Hiérarchie des rôles tenant (assertWeddingRole/Write)
 *
 * Politique : observer < planner < owner < super_admin.
 *  - lecture            → assertWeddingRead  (observer inclus)
 *  - écriture           → assertWeddingWrite (observer EXCLU)
 *  - gestion de membres → assertWeddingRole(·, "owner")
 */

import { beforeAll, describe, expect, test } from "vitest";

import { assertWeddingRead, assertWeddingRole, assertWeddingWrite } from "@/lib/tenancy";

import {
  resetTenancyData,
  seedTenancyFixtures,
  type TenancyFixtures,
} from "./helpers";

let fx: TenancyFixtures;

beforeAll(async () => {
  await resetTenancyData();
  fx = await seedTenancyFixtures();
});

describe("CAS 2 — assertWeddingWrite : l'observer est exclu de l'écriture", () => {
  test("l'observer du mariage A reçoit 403 en écriture", async () => {
    await expect(
      assertWeddingWrite(fx.observer.id, fx.weddingA.id)
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 403,
      message: expect.stringContaining("Rôle insuffisant"),
    });
  });

  test.each(["planner", "owner"] as const)(
    "le membre %s du mariage A écrit sans erreur",
    async (role) => {
      const user = role === "planner" ? fx.planner : fx.owner;
      const membership = await assertWeddingWrite(user.id, fx.weddingA.id);
      expect(membership.role).toBe(role);
    }
  );
});

describe("CAS 2 — assertWeddingRole : niveau requis exact", () => {
  test("l'opération réservée au owner refuse le planner (403)", async () => {
    await expect(
      assertWeddingRole(fx.planner.id, fx.weddingA.id, "owner")
    ).rejects.toMatchObject({ status: 403 });
  });

  test("l'opération réservée au planner accepte l'owner", async () => {
    const membership = await assertWeddingRole(
      fx.owner.id,
      fx.weddingA.id,
      "planner"
    );
    expect(membership.role).toBe("owner");
  });

  test("l'observer passe en lecture (assertWeddingRead)", async () => {
    const membership = await assertWeddingRead(
      fx.observer.id,
      fx.weddingA.id
    );
    expect(membership.role).toBe("observer");
  });
});

describe("CAS 2 — bypass super_admin au-dessus de la hiérarchie", () => {
  test("le super_admin passe une opération réservée au owner sans être membre", async () => {
    const membership = await assertWeddingRole(
      fx.superAdmin.id,
      fx.weddingB.id,
      "owner"
    );
    expect(membership.role).toBe("super_admin");
  });
});
