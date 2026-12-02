"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { useAuthStore, type AuthUser } from "@/stores/auth-store";
import { AeBadge } from "@/components/ae/ae-badge";
import { AeButton } from "@/components/ae/ae-button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

/**
 * AE WEDDINGS — Coquille du Back-office Super Admin
 *
 * - Sidebar collapsible (desktop) + drawer (mobile) : navigation plateforme,
 *   rappel des règles d'isolation, bloc utilisateur + déconnexion.
 * - Garde déjà appliquée côté serveur (layout) : ici, UI uniquement.
 * - Design "Royal Tech" : glass or/noir, hairline dorée, Cinzel/Inter.
 */

const SIDEBAR_STORAGE_KEY = "ae.admin.sidebar.collapsed";

const NAV_ITEMS = [
  {
    href: "/admin",
    label: "Vue d'ensemble",
    icon: LayoutDashboard,
  },
] as const;

function BrandMark({ collapsed }: { collapsed: boolean }) {
  return (
    <Link
      href="/admin"
      className="flex items-center gap-3 rounded-xl px-1 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      aria-label="AE Weddings — Back-office"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/40 bg-[image:var(--gradient-gold)] font-display text-sm font-bold tracking-wider text-[#050505]">
        AE
      </span>
      {!collapsed ? (
        <span className="min-w-0">
          <span className="block font-display text-[15px] font-semibold leading-tight text-cream">
            AE Weddings
          </span>
          <span className="block font-ui text-[10px] uppercase tracking-[0.22em] text-gold-light">
            Back-office
          </span>
        </span>
      ) : null}
    </Link>
  );
}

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
              {user.name ?? "Admin"}
            </span>
            <span className="flex items-center gap-1.5 truncate text-[11px] text-muted-foreground">
              <ShieldCheck aria-hidden className="size-3 text-gold" />
              Super Admin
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

export function AdminShell({
  user,
  children,
}: {
  user: AuthUser;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const logout = useAuthStore((s) => s.logout);
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);

  // Restaure l'état collapsible (persisté côté client uniquement).
  React.useEffect(() => {
    const stored = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (stored === "1") setCollapsed(true);
  }, []);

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

  const navContent = (collapsed: boolean) => (
    <nav
      aria-label="Navigation back-office"
      className="flex min-h-0 flex-1 flex-col gap-6 px-3 pb-4"
    >
      <ul className="flex flex-col gap-1.5" aria-label="Sections">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                onClick={() => setMobileOpen(false)}
                title={collapsed ? item.label : undefined}
                aria-current={item.href === "/admin" ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-xl border border-gold/20 bg-gold/5 px-3 py-2.5 text-gold-light outline-none transition-all duration-200 focus-visible:ring-2 focus-visible:ring-ring/50 hover:border-gold/30 hover:bg-gold/10",
                  collapsed && "justify-center px-2"
                )}
              >
                <Icon aria-hidden className="size-4" />
                {!collapsed ? (
                  <span className="text-sm font-medium">{item.label}</span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>

      {!collapsed ? (
        <div className="rounded-2xl border border-gold/15 bg-gold/5 p-3.5">
          <p className="flex items-center gap-2 font-ui text-[10px] font-semibold uppercase tracking-[0.2em] text-gold-light">
            <Globe aria-hidden className="size-3.5" />
            Isolation multi-tenant
          </p>
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
            Chaque mariage est un tenant cloisonné : les données ne sont
            jamais croisées et l&apos;accès public n&apos;existe que pour les
            mariages publiés et actifs.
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
        <div
          className={cn(
            "flex items-center justify-between p-4 pb-2",
            collapsed && "justify-center px-2"
          )}
        >
          <BrandMark collapsed={collapsed} />
        </div>
        {navContent(collapsed)}
      </aside>

      {/* Colonne principale */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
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
            aria-label={
              collapsed ? "Déployer le menu latéral" : "Replier le menu latéral"
            }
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
              Administration de la plateforme
            </p>
            <p className="hidden truncate text-[11px] text-muted-foreground sm:block">
              Mariages, gestionnaires et modération
            </p>
          </div>

          <AeBadge variant="outline" className="hidden sm:inline-flex">
            <ShieldCheck aria-hidden />
            Super Admin
          </AeBadge>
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
    </div>
  );
}
