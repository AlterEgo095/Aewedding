import { NextResponse } from "next/server";

import { getSessionUser } from "@/lib/auth";

/**
 * GET /api/auth/me
 * Renvoie l'utilisateur de la session courante, ou 401.
 */
export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
    }
    return NextResponse.json({ user });
  } catch (error) {
    console.error("[auth/me]", error);
    return NextResponse.json(
      { error: "Erreur serveur. Réessayez plus tard." },
      { status: 500 }
    );
  }
}
