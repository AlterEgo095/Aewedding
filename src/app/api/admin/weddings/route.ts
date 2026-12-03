import crypto from "node:crypto";
import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
import { assertCsrf } from "@/lib/csrf-guard";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import {
  apiErrorResponse,
  toAdminWeddingDTO,
} from "@/lib/api-helpers";
import {
  listAllWeddingsForAdmin,
  requireSuperAdmin,
  slugify,
} from "@/lib/tenancy";
import { adminCreateWeddingSchema, zodFieldErrors } from "@/lib/validators";

/**
 * AE WEDDINGS — Back-office Super Admin
 *
 * GET  /api/admin/weddings — liste globale des mariages (tous tenants)
 *                              Garde : requireSuperAdmin.
 * POST /api/admin/weddings — création d'un mariage + délégation au
 *      gestionnaire (compte créé si nécessaire). Garde : requireSuperAdmin.
 *
 * Le mot de passe temporaire du gestionnaire (s'il est créé) est retourné
 * UNE SEULE fois dans la réponse — il n'est plus jamais consultable ensuite.
 */

/** Mot de passe temporaire fort et lisible (préfixe de marque + aléa). */
function generateTemporaryPassword(): string {
  return `Ae-${crypto.randomBytes(9).toString("base64url")}`;
}

/** Slug unique : slugify + vérification, avec suffixe aléatoire en cas de collision. */
async function uniqueSlug(base: string): Promise<string> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate =
      attempt === 0
        ? base
        : `${base}-${crypto.randomBytes(2).toString("hex")}`;
    const exists = await db.wedding.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!exists) return candidate;
  }
  return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}

/* ------------------------------------------------------------------ */
/* GET — liste globale                                                  */
/* ------------------------------------------------------------------ */

export async function GET() {
  try {
    await requireSuperAdmin();
    const weddings = await listAllWeddingsForAdmin();
    return NextResponse.json({ weddings: weddings.map(toAdminWeddingDTO) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/* ------------------------------------------------------------------ */
/* POST — créer un mariage et déléguer au gestionnaire                  */
/* ------------------------------------------------------------------ */

export async function POST(request: Request) {
  try {
    assertCsrf(request);
    await requireSuperAdmin();

    if (!rateLimit(clientKey(request, "admin-create-wedding"), 10, 60_000)) {
      return NextResponse.json(
        { error: "Trop de requêtes. Réessayez dans une minute." },
        { status: 429 }
      );
    }

    const body: unknown = await request.json().catch(() => null);
    const parsed = adminCreateWeddingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Données invalides.",
          fieldErrors: zodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const {
      name,
      date,
      location,
      managerEmail,
      managerName,
      managerPassword,
    } = parsed.data;
    const email = managerEmail.toLowerCase().trim();

    // Slug généré avant la transaction (lecture pure, évite les allers-retours).
    const slug = await uniqueSlug(slugify(name));

    const result = await db.$transaction(async (tx) => {
      // 1) Compte gestionnaire : existant (réutilisé) ou créé à la volée.
      let manager = await tx.user.findUnique({ where: { email } });
      let temporaryPassword: string | null = null;
      let accountCreated = false;

      if (!manager) {
        temporaryPassword = managerPassword ?? generateTemporaryPassword();
        manager = await tx.user.create({
          data: {
            email,
            name: managerName?.trim() ?? name,
            passwordHash: await hashPassword(temporaryPassword),
            role: "manager",
          },
        });
        accountCreated = true;
      } else if (manager.role === "user") {
        // Compte existant promu gestionnaire (aucun droit global supplémentaire
        // : l'accès reste régi par wedding_members).
        manager = await tx.user.update({
          where: { id: manager.id },
          data: { role: "manager" },
        });
      }

      // 2) Tenant : mariage en brouillon, propriété du gestionnaire.
      const wedding = await tx.wedding.create({
        data: {
          name,
          slug,
          date: date ? new Date(`${date}T12:00:00.000Z`) : null,
          location: location?.trim() || null,
          ownerId: manager.id,
          // 3) Délégation : membership "owner" créée dans la même transaction.
          members: { create: { userId: manager.id, role: "owner" } },
        },
        include: {
          owner: { select: { id: true, email: true, name: true } },
          members: { where: { role: "owner" }, select: { userId: true } },
          _count: { select: { guests: true, media: true, program: true } },
        },
      });

      return { wedding, temporaryPassword, accountCreated };
    });

    return NextResponse.json(
      {
        wedding: toAdminWeddingDTO(result.wedding),
        manager: {
          id: result.wedding.owner.id,
          email: result.wedding.owner.email,
          name: result.wedding.owner.name,
          temporaryPassword: result.temporaryPassword,
          accountCreated: result.accountCreated,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
