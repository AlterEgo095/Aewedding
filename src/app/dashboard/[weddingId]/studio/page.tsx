import { redirect } from "next/navigation";

/**
 * AE WEDDINGS — Studio IA (route héritée)
 *
 * La Phase 6 déplace le Studio IA vers /manager/[weddingId]/ai-studio
 * (vue scindée conversation streamée + aperçu live). Cette route héritée
 * redirige pour préserver les favoris et liens internes existants.
 */
export default async function LegacyStudioPage({
  params,
}: {
  params: Promise<{ weddingId: string }>;
}) {
  const { weddingId } = await params;
  redirect(`/manager/${weddingId}/ai-studio`);
}
