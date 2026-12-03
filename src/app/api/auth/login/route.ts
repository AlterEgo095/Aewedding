import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { createSession, publicUser, verifyPassword } from "@/lib/auth";
import { assertCsrf } from "@/lib/csrf-guard";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/validators";

/**
 * POST /api/auth/login
 * Vérifie les identifiants et ouvre une session (cookie httpOnly).
 * Message d'erreur générique pour ne pas révéler l'existence d'un compte.
 */
export async function POST(request: Request) {
  try {
    assertCsrf(request);
    if (!rateLimit(clientKey(request, "login"), 10, 60_000)) {
      return NextResponse.json(
        { error: "Trop de tentatives. Réessayez dans une minute." },
        { status: 429 }
      );
    }

    const body: unknown = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Données invalides." },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase().trim();
    const user = await db.user.findUnique({ where: { email } });

    // scrypt asynchrone : ne bloque pas l'event loop pendant la dérivation.
    const ok = user
      ? await verifyPassword(parsed.data.password, user.passwordHash)
      : false;
    if (!user || !ok) {
      return NextResponse.json(
        { error: "Email ou mot de passe incorrect." },
        { status: 401 }
      );
    }

    await createSession(user.id);

    return NextResponse.json({ user: publicUser(user) });
  } catch (error) {
    console.error("[auth/login]", error);
    return NextResponse.json(
      { error: "Erreur serveur. Réessayez plus tard." },
      { status: 500 }
    );
  }
}
