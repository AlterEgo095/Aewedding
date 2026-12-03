/**
 * ÉTAPE 3 — CAS 1/4 : Isolation des accès tenant (assertWeddingAccess)
 *
 * Politique : un utilisateur n'accède aux données d'un mariage QUE s'il est
 * membre de ce mariage (table wedding_members). Le super_admin plateforme
 * passe toujours (bypass de modération). Toute autre combinaison → 403.
 */

import { beforeAll, describe, expect, test } from "vitest";

import { ApiError, assertWeddingAccess } from "@/lib/tenancy";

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

describe("CAS 1 — assertWeddingAccess bloque le cross-tenant", () => {
  test("un utilisateur membre d'UN AUTRE mariage reçoit 403", async () => {
    // « outsider » est owner du mariage B, jamais membre du mariage A.
    await expect(
      assertWeddingAccess(fx.outsider.id, fx.weddingA.id)
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 403,
      message: "Accès refusé à ce mariage.",
    } satisfies Partial<ApiError>);
  });

  test("un identifiant d'utilisateur inexistant reçoit 403 (jamais 500)", async () => {
    await expect(
      assertWeddingAccess("user-qui-nexiste-pas", fx.weddingA.id)
    ).rejects.toMatchObject({ status: 403 });
  });

  test("un mariage inexistant reçoit 403 (pas de divulgation d'existence)", async () => {
    await expect(
      assertWeddingAccess(fx.owner.id, "wedding-qui-nexiste-pas")
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe("CAS 1 — assertWeddingAccess autorise le membre légitime", () => {
  test.each([
    ["owner", "owner"] as const,
    ["planner", "planner"] as const,
    ["observer", "observer"] as const,
  ])("le membre %s du mariage A accède à son tenant", async (_label, role) => {
    const user =
      role === "owner"
        ? fx.owner
        : role === "planner"
          ? fx.planner
          : fx.observer;
    const membership = await assertWeddingAccess(user.id, fx.weddingA.id);
    expect(membership.weddingId).toBe(fx.weddingA.id);
    expect(membership.userId).toBe(user.id);
    expect(membership.role).toBe(role);
  });
});

describe("CAS 1 — bypass super_admin (modération plateforme)", () => {
  test("le super_admin accède à un tenant dont il n'est PAS membre", async () => {
    const membership = await assertWeddingAccess(
      fx.superAdmin.id,
      fx.weddingA.id
    );
    expect(membership.role).toBe("super_admin");
    expect(membership.id).toBe("platform-bypass");
    expect(membership.weddingId).toBe(fx.weddingA.id);
  });
});
