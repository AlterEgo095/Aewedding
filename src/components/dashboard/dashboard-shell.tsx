"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Heart,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { useAuthStore, type AuthUser } from "@/stores/auth-store";
import type { WeddingDTO } from "@/lib/types";
import { AeBadge } from "@/components/ae/ae-badge";
import { AeButton } from "@/components/ae/ae-button";
import { WeddingCreateDialog } from "@/components/dashboard/wedding-create-dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

/**
 * AE WEDDINGS — Coquille du dashboard
 *
 * - Sidebar collapsible (desktop) : logo, liste des mariages du tenant,
 *   création de mariage, bloc utilisateur + déconnexion.
 * - Drawer plein écran (mobile) via Sheet.
 * - Header fixe avec hairline dorée, respectant la hiérarchie visuelle.
 *
 * La liste des mariages est fournie par le layout serveur ; après une
 * création, router.refresh() recharge ces props.
 */

const SIDEBAR_STORAGE_KEY = "ae.sidebar.collapsed";

function formatWeddingDate(date: string | null): string | null {
  if (!date) return null;
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

/* ------------------------------------------------------------------ */
/* Logo                                                                */
/* ------------------------------------------------------------------ */

function BrandMark({ collapsed }: { collapsed: boolean }) {
  return (
    <Link
      href="/dashboard"
      className="flex items-center gap-3 rounded-xl px-1 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      aria-label="AE Weddings — Accueil du tableau de bord"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/40 bg-gold/10 font-display text-sm font-bold tracking-wider text-gold-light">
        AE
      </span>
      {!collapsed ? (
        <span className="min-w-0">
          <span className="block font-display text-[15px] font-semibold leading-tight text-cream">
            AE Weddings
          </span>
          <span className="block font-ui text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
            Espace planner
          </span>
        </span>
      ) : null}
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/* Liste des mariages                                                  */
/* ------------------------------------------------------------------ */

function WeddingNavList({
  weddings,
  collapsed,
  onNavigate,
}: {
  weddings: WeddingDTO[];
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  if (weddings.length === 0) {
    return (
      <p
        className={cn(
          "rounded-xl border border-dashed border-gold/20 px-3 py-4 text-center text-xs leading-relaxed text-muted-foreground",
          collapsed && "px-2"
        )}
      >
        {collapsed ? "—" : "Aucun mariage pour le moment."}
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-1.5" aria-label="Vos mariages">
      {weddings.map((wedding) => {
        const href = `/dashboard/${wedding.id}`;
        const active = pathname === href || pathname.startsWith(`${href}/`);
        const dateLabel = formatWeddingDate(wedding.date);

        return (
          <li key={wedding.id}>
            <Link
              href={href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              title={collapsed ? wedding.name : undefined}
              className={cn(
                "group flex items-center gap-3 rounded-xl border px-3 py-2.5 outline-none transition-all duration-200 focus-visible:ring-2 focus-visible:ring-ring/50",
                active
                  ? "border-gold/40 bg-gold/10 text-gold-light"
                  : "border-transparent text-muted-foreground hover:border-gold/20 hover:bg-gold/5 hover:text-cream",
                collapsed && "justify-center px-2"
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-[11px] font-semibold",
                  active
                    ? "border-gold/50 bg-gold/15 text-gold-light"
                    : "border-gold/15 bg-surface-2 text-muted-foreground group-hover:text-gold-light"
                )}
              >
                {wedding.name.slice(0, 2).toUpperCase()}
              </span>
              {!collapsed ? (
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium leading-snug">
                    {wedding.name}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {dateLabel ?? `${wedding.guestsCount ?? 0} invité(s)`}
                  </span>
                </span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Bloc utilisateur                                                    */
/* ------------------------------------------------------------------ */

function UserBlock({
  user,
  collapsed,
  onLogout,
}: {
  user: AuthUser;
  collapsed: boolean;
  onLogout: () => void;
}) {
  const initial = (user.name ?? user.email).slice(0, 1).toUpperCase();

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-2xl border border-gold/15 bg-surface-2/60 p-3",
        collapsed && "justify-center p-2"
      )}
    >
      <span
        aria-hidden
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gold/40 bg-[image:var(--gradient-gold)] text-xs font-bold text-[#050505]"
      >
        {initial}
      </span>
      {!collapsed ? (
        <>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-cream">
              {user.name ?? "Planner"}
            </span>
            <span className="block truncate text-[11px] text-muted-foreground">
              {user.email}
            </span>
          </span>
          <button
            type="button"
            onClick={onLogout}
            aria-label="Se déconnecter"
            title="Se déconnecter"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <LogOut aria-hidden className="size-4" />
          </button>
        </>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Shell principal                                                     */
/* ------------------------------------------------------------------ */

export function DashboardShell({
  user,
  weddings: initialWeddings,
  children,
}: {
  user: AuthUser;
  weddings: WeddingDTO[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const logout = useAuthStore((s) => s.logout);
  const [weddings, setWeddings] = React.useState(initialWeddings);
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [createOpen, setCreateOpen] = React.useState(false);

  // Restaure l'état collapsible (persisté côté client uniquement).
  React.useEffect(() => {
    const stored = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (stored === "1") setCollapsed(true);
  }, []);

  /**
   * Fraîcheur garantie : à chaque changement de route (ex. après la
   * création d'un mariage), on resynchronise la liste côté client.
   * Le Router Cache RSC peut servir un layout périmé ; cet effet
   * neutralise ce décalage pour la donnée critique (liste des tenants).
   */
  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/weddings")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { weddings?: WeddingDTO[] } | null) => {
        if (!cancelled && data?.weddings) setWeddings(data.weddings);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      return next;
    });
  }

  async function handleLogout() {
    await logout();
    router.replace("/");
    router.refresh();
  }

  /* --------- Contenu de navigation (partagé sidebar / drawer) ------ */

  const navContent = (collapsed: boolean) => (
    <nav
      aria-label="Navigation principale"
      className="flex min-h-0 flex-1 flex-col gap-6 px-3 pb-4"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        {!collapsed ? (
          <p className="px-2 font-ui text-[10px] font-semibold uppercase tracking-[0.24em] text-muted-foreground/70">
            Vos mariages
          </p>
        ) : null}
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto pr-0.5">
          <WeddingNavList weddings={weddings} collapsed={collapsed} onNavigate={() => setMobileOpen(false)} />
        </div>
        <AeButton
          variant="outline"
          size={collapsed ? "icon" : "default"}
          onClick={() => {
            setMobileOpen(false);
            setCreateOpen(true);
          }}
          aria-label="Créer un nouveau mariage"
        >
          <Plus aria-hidden />
          {!collapsed ? "Nouveau mariage" : null}
        </AeButton>
      </div>

      {!collapsed ? (
        <div className="rounded-2xl border border-gold/15 bg-gold/5 p-3.5">
          <p className="flex items-center gap-2 font-ui text-[10px] font-semibold uppercase tracking-[0.2em] text-gold-light">
            <Sparkles aria-hidden className="size-3.5" />
            Agent IA
          </p>
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
            Thème, invitations, invités et emails : déléguez tout à
            l&apos;assistant dans l&apos;espace de chaque mariage.
          </p>
        </div>
      ) : null}

      <UserBlock user={user} collapsed={collapsed} onLogout={handleLogout} />
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-background">
      {/* Sidebar desktop */}
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-gold/15 bg-surface/60 backdrop-blur-xl transition-[width] duration-300 md:flex",
          collapsed ? "w-[84px]" : "w-72"
        )}
      >
        <div className={cn("flex items-center justify-between p-4 pb-2", collapsed && "justify-center px-2")}>
          <BrandMark collapsed={collapsed} />
        </div>
        {navContent(collapsed)}
      </aside>

      {/* Colonne principale */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        {/* Header */}
        <header className="glass sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-gold/15 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Ouvrir le menu"
            className="flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-gold/10 hover:text-gold-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 md:hidden"
          >
            <Menu aria-hidden className="size-5" />
          </button>

          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Déployer le menu latéral" : "Replier le menu latéral"}
            aria-expanded={!collapsed}
            className="hidden h-11 w-11 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-gold/10 hover:text-gold-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 md:flex"
          >
            {collapsed ? (
              <PanelLeftOpen aria-hidden className="size-5" />
            ) : (
              <PanelLeftClose aria-hidden className="size-5" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-sm font-semibold text-cream">
              Tableau de bord
            </p>
            <p className="hidden truncate text-[11px] text-muted-foreground sm:block">
              {weddings.length} mariage{weddings.length > 1 ? "s" : ""} sous votre orchestration
            </p>
          </div>

          {user.role === "super_admin" ? (
            <AeButton
              asChild
              variant="dark"
              size="sm"
              className="hidden sm:inline-flex"
            >
              <Link href="/admin" aria-label="Ouvrir le back-office">
                <ShieldCheck aria-hidden />
                Back-office
              </Link>
            </AeButton>
          ) : null}

          <AeBadge variant="gold" className="hidden lg:inline-flex">
            <Heart aria-hidden />
            Multi-tenant sécurisé
          </AeBadge>

          <span
            aria-hidden
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gold/40 bg-[image:var(--gradient-gold)] text-xs font-bold text-[#050505] md:hidden"
          >
            {(user.name ?? user.email).slice(0, 1).toUpperCase()}
          </span>
        </header>

        <main className="flex min-h-0 flex-1 flex-col">{children}</main>
      </div>

      {/* Drawer mobile */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent
          side="left"
          className="flex w-72 flex-col gap-0 border-gold/25 bg-[#0b0b0d]/95 p-0 backdrop-blur-xl"
        >
          <SheetHeader className="border-b border-gold/15 p-4 pb-3">
            <SheetTitle asChild>
              <div>
                <BrandMark collapsed={false} />
              </div>
            </SheetTitle>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col pt-4">
            {navContent(false)}
          </div>
        </SheetContent>
      </Sheet>

      <WeddingCreateDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
