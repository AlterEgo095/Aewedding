import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { apiErrorResponse, requireUser } from "@/lib/api-helpers";
import { buildCsv, csvCell, RSVP_LABELS } from "@/lib/csv";
import { assertWeddingRead } from "@/lib/tenancy";

/**
 * AE WEDDINGS — Export CSV de la liste d'invités (Phase 7)
 *
 * GET /api/weddings/[weddingId]/guests/export
 *     Fichier `text/csv` (séparateur `;`, BOM UTF-8 pour Excel FR) contenant :
 *     nom, email, RSVP, table, régime, lien d'invitation personnel, dates.
 *
 * Confidentialité : la liste est PROTÉGÉE par la session (assertWeddingRead) —
 * elle n'est jamais publique. Le lien d'invitation contient le guestToken
 * (capacité d'accès du portail) : c'est précisément l'objet de l'export
 * (diffuser les liens aux invités), d'où son inclusion volontaire ici.
 * GET ne nécessite pas de garde CSRF (aucune mutation).
 *
 * 7.5-4b : la logique CSV (csvCell / RSVP_LABELS / BOM-;-CRLF) vit dans
 * src/lib/csv.ts, partagée avec l'export par foyer — NON dupliquée ici.
 */
const DATE_FMT = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

function formatDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : DATE_FMT.format(d);
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ weddingId: string }> }
) {
  try {
    const { weddingId } = await params;
    const user = await requireUser();
    await assertWeddingRead(user.id, weddingId);

    const [wedding, guests] = await Promise.all([
      db.wedding.findUnique({
        where: { id: weddingId },
        select: { slug: true },
      }),
      db.guest.findMany({
        where: { weddingId },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    if (!wedding) {
      return NextResponse.json({ error: "Mariage introuvable." }, { status: 404 });
    }

    const origin = new URL(request.url).origin;
    const header = [
      "Nom",
      "Email",
      "RSVP",
      "Table",
      "Régime alimentaire",
      "Lien d'invitation",
      "Email envoyé le",
      "Ajouté le",
    ];

    const rows = guests.map((g) =>
      [
        csvCell(g.name),
        csvCell(g.email ?? ""),
        csvCell(RSVP_LABELS[g.rsvpStatus] ?? g.rsvpStatus),
        csvCell(g.tableNumber === null ? "" : `Table ${g.tableNumber}`),
        csvCell(g.dietaryReqs ?? ""),
        csvCell(
          `${origin}/m/${wedding.slug}/invitation/${g.guestToken}`
        ),
        csvCell(formatDate(g.emailSentAt?.toISOString() ?? null)),
        csvCell(formatDate(g.createdAt.toISOString())),
      ]
    );

    const csv = buildCsv(header, rows);

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="invites-${wedding.slug}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
