import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { apiErrorResponse, requireUser } from "@/lib/api-helpers";
import { resolvePublicBaseUrl } from "@/lib/email";
import { buildCsv, csvCell, RSVP_LABELS, slugifyFilename } from "@/lib/csv";
import { assertWeddingRead } from "@/lib/tenancy";

/**
 * AE WEDDINGS — Export CSV d'UN foyer (Phase 7.5-4b — dashboard par foyer)
 *
 * GET /api/weddings/[weddingId]/households/[householdId]/export
 *     Fichier `text/csv` (séparateur `;`, BOM UTF-8 pour Excel FR) — UNE
 *     LIGNE PAR INVITÉ du foyer (pas une ligne par foyer) : nom, email,
 *     rôle (Principal / Membre / Enfant · N ans), âge, RSVP, régime
 *     alimentaire, lien d'invitation personnel tokenisé
 *     (`{base}/m/{wedding.slug}/invitation/{guestToken}` — base =
 *     NEXT_PUBLIC_APP_URL sinon origine de la requête, via
 *     resolvePublicBaseUrl, réutilisé de la campagne email Phase 7).
 *
 * Sécurité (même discipline que les autres routes foyers) :
 *  · requireUser() puis assertWeddingRead(user.id, weddingId) — c'est une
 *    LECTURE : l'observer a le droit d'exporter, aucune garde CSRF (aucune
 *    mutation), aucune vérification de capacité ;
 *  · lookup UNIQUE du foyer filtré par `{ id: householdId, weddingId }` →
 *    404 UNIFORME « Foyer introuvable » (aucune distinction entre
 *    « n'existe pas » et « hors-tenant » — pas d'énumération inter-tenants) ;
 *  · membres ordonnés `[{ isPrimary: "desc" }, { name: "asc" }]` — le
 *    contact principal d'abord, puis l'ordre alphabétique.
 *
 * Le nom de fichier est un slug déterministe du foyer :
 * `foyer-famille-dupont.csv` (slugifyFilename — le slug public aléatoire de
 * tenancy.slugify est inadapté à une pièce jointe).
 * Générateur CSV réutilisé de l'export global Phase 7 (src/lib/csv.ts) —
 * logique BOM / `;` / échappement NON dupliquée.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ weddingId: string; householdId: string }> }
) {
  try {
    const { weddingId, householdId } = await params;
    const user = await requireUser();
    await assertWeddingRead(user.id, weddingId);

    // 1) Lookup unique du foyer, filtré par le tenant — 404 uniforme.
    const household = await db.household.findFirst({
      where: { id: householdId, weddingId },
      select: { name: true },
    });
    if (!household) {
      return NextResponse.json(
        { error: "Foyer introuvable." },
        { status: 404 }
      );
    }

    // 2) Slug du mariage + membres du foyer (2 requêtes plates, zéro N+1).
    const [wedding, guests] = await Promise.all([
      db.wedding.findUnique({
        where: { id: weddingId },
        select: { slug: true },
      }),
      db.guest.findMany({
        where: { householdId, weddingId },
        orderBy: [{ isPrimary: "desc" }, { name: "asc" }],
      }),
    ]);
    if (!wedding) {
      return NextResponse.json(
        { error: "Mariage introuvable." },
        { status: 404 }
      );
    }

    // 3) Colonnes cohérentes avec l'export global Phase 7 (Nom/Email/RSVP/
    //    Régime/Lien) + colonnes foyer 7.5 (Rôle, Âge).
    const base = resolvePublicBaseUrl(new URL(request.url).origin);
    const header = [
      "Nom",
      "Email",
      "Rôle",
      "Âge",
      "RSVP",
      "Régime alimentaire",
      "Lien d'invitation",
    ];

    const rows = guests.map((g) => {
      const role = g.isPrimary
        ? "Principal"
        : g.isChild
          ? `Enfant${typeof g.age === "number" ? ` · ${g.age} ans` : ""}`
          : "Membre";
      return [
        csvCell(g.name),
        csvCell(g.email ?? ""),
        csvCell(role),
        csvCell(g.age ?? ""),
        csvCell(RSVP_LABELS[g.rsvpStatus] ?? g.rsvpStatus),
        csvCell(g.dietaryReqs ?? ""),
        csvCell(`${base}/m/${wedding.slug}/invitation/${g.guestToken}`),
      ];
    });

    const csv = buildCsv(header, rows);

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="foyer-${slugifyFilename(household.name)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
