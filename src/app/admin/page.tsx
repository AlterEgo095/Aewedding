import { listAllWeddingsForAdmin } from "@/lib/tenancy";
import { toAdminWeddingDTO } from "@/lib/api-helpers";
import { getSessionUser } from "@/lib/auth";
import { AdminDashboard } from "@/components/admin/admin-dashboard";

/**
 * AE WEDDINGS — Page d'accueil du Back-office (Super Admin)
 *
 * Server Component : charge la liste complète des tenants et la descend
 * au client (stats + table + actions). Le guard d'accès est déjà appliqué
 * par le layout (super_admin uniquement) — on revalide ici par prudence
 * avant toute lecture de données.
 */
export default async function AdminDashboardPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") {
    return null; // Ne devrait jamais arriver (layout = garde primaire).
  }

  const weddings = (await listAllWeddingsForAdmin()).map(toAdminWeddingDTO);

  return <AdminDashboard initialWeddings={weddings} />;
}
