import { NextResponse } from "next/server";

import { destroySession } from "@/lib/auth";

/**
 * POST /api/auth/logout
 * Révoque la session en base et supprime le cookie.
 */
export async function POST() {
  try {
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
