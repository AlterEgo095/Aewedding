import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { requireUser, apiErrorResponse, toWeddingDTO } from "@/lib/api-helpers";
import { assertCsrf } from "@/lib/csrf-guard";
import { slugify } from "@/lib/tenancy";
import { DEFAULT_THEME } from "@/lib/theme";
import { createWeddingSchema } from "@/lib/validators";
import type { Wedding } from "@prisma/client";

/**
 * GET  /api/weddings — mariages accessibles à l'utilisateur connecté.
 * POST /api/weddings — création d'un nouveau tenant (mariage) :
 *   - thème par défaut "Or & Noir",
 *   - membership "owner" pour le créateur (garde multi-tenant).
 */
export async function GET() {
  try {
    const user = await requireUser();
    const weddings = await db.wedding.findMany({
      where: { members: { some: { userId: user.id } } },
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { guests: true, invitations: true } } },
    });
    return NextResponse.json({ weddings: weddings.map(toWeddingDTO) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/** Slug unique avec repli aléatoire en cas de collision (P2002). */
async function createWeddingWithMember(
  data: {
    name: string;
    date: Date | null;
    location: string | null;
    ownerId: string;
    themeConfig: string;
  },
  attempt = 0
): Promise<Wedding> {
  try {
    // Transaction atomique : un mariage sans membership serait orphelin
    // (inaccessible à jamais) — les deux écritures réussissent ou aucune.
    return await db.$transaction(async (tx) => {
      const wedding = await tx.wedding.create({
        data: { ...data, slug: slugify(data.name) },
      });
      // Le créateur devient "owner" du tenant — pivot de l'isolation.
      await tx.weddingMember.create({
        data: { weddingId: wedding.id, userId: data.ownerId, role: "owner" },
      });
      return wedding;
    });
  } catch (error) {
    if (
      attempt < 3 &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return createWeddingWithMember(data, attempt + 1);
    }
    throw error;
  }
}

export async function POST(request: Request) {
  try {
    assertCsrf(request);
    const user = await requireUser();

    const body: unknown = await request.json().catch(() => null);
    const parsed = createWeddingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Données invalides.",
        },
        { status: 400 }
      );
    }

    const { name, date, location } = parsed.data;
    const weddingDate = date ? new Date(`${date}T12:00:00.000Z`) : null;

    const wedding = await createWeddingWithMember({
      name: name.trim(),
      date: weddingDate && !Number.isNaN(weddingDate.getTime()) ? weddingDate : null,
      location: location?.trim() || null,
      ownerId: user.id,
      themeConfig: JSON.stringify(DEFAULT_THEME),
    });

    return NextResponse.json(
      {
        wedding: toWeddingDTO({ ...wedding, _count: { guests: 0, invitations: 0 } }),
      },
      { status: 201 }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
