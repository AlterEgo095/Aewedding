import { NextResponse } from "next/server";

import { assertCsrf } from "@/lib/csrf-guard";
import { destroySession } from "@/lib/auth";

/**
 * POST /api/auth/logout
 * Révoque la session en base et supprime le cookie.
 * CSRF (Étape 4) : mutation protégée par double-submit — l'appel est
 * instrumenté automatiquement par l'intercepteur fetch client.
 */
export async function POST(request: Request) {
  try {
    assertCsrf(request);
    await destroySession();
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[auth/logout]", error);
    return NextResponse.json(
      { error: "Erreur serveur. Réessayez plus tard." },
      { status: 500 }
    );
  }
}
