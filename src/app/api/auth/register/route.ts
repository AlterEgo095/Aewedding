import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { createSession, hashPassword, publicUser } from "@/lib/auth";
import { assertCsrf } from "@/lib/csrf-guard";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { registerSchema, zodFieldErrors } from "@/lib/validators";

/**
 * POST /api/auth/register
 * Crée un compte (scrypt) + une session, pose le cookie httpOnly.
 */
export async function POST(request: Request) {
  try {
    assertCsrf(request);
    if (!rateLimit(clientKey(request, "register"), 8, 60_000)) {
      return NextResponse.json(
        { error: "Trop de tentatives. Réessayez dans une minute." },
        { status: 429 }
      );
    }

    const body: unknown = await request.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Données invalides.",
          fieldErrors: zodFieldErrors(parsed.error),
        },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase().trim();
    const { name, password } = parsed.data;

    const existing = await db.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json(
        {
          error: "Un compte existe déjà avec cet email.",
          fieldErrors: { email: "Un compte existe déjà avec cet email." },
        },
        { status: 409 }
      );
    }

    const user = await db.user.create({
      data: {
        email,
        name,
        passwordHash: await hashPassword(password),
      },
    });

    await createSession(user.id);

    return NextResponse.json({ user: publicUser(user) }, { status: 201 });
  } catch (error) {
    console.error("[auth/register]", error);
    return NextResponse.json(
      { error: "Erreur serveur. Réessayez plus tard." },
      { status: 500 }
    );
  }
}
