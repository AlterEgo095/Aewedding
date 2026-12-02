"use client";

import * as React from "react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { useAuthStore } from "@/stores/auth-store";

import { AeButton } from "./ae-button";

/**
 * AE WEDDINGS — En-tête fixe glassmorphism
 * Devient opaque (vitre + ombre) après 24px de défilement.
 * Sensitive à l'authentification : CTA -> modale, puis nom + déconnexion.
 */
const NAV_LINKS = [
  { href: "#fonctionnalites", label: "Fonctionnalités" },
  { href: "#processus", label: "Déroulement" },
  { href: "#design-system", label: "Design System" },
] as const;

export function SiteHeader() {
  const [scrolled, setScrolled] = useState(false);
  const { toast } = useToast();

  const user = useAuthStore((s) => s.user);
  const status = useAuthStore((s) => s.status);
  const openDialog = useAuthStore((s) => s.openDialog);
  const logout = useAuthStore((s) => s.logout);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Charge la session courante une seule fois au montage
  useEffect(() => {
    void useAuthStore.getState().fetchMe();
  }, []);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-all duration-500",
        scrolled
          ? "glass shadow-[0_10px_40px_rgba(0,0,0,0.55)]"
          : "border-b border-transparent bg-transparent"
      )}
    >
      {/* Lien d'évitement pour lecteurs d'écran / navigation clavier */}
      <a
        href="#contenu"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-gold focus:px-5 focus:py-2.5 focus:font-ui focus:text-sm focus:font-semibold focus:text-ink"
      >
        Aller au contenu
      </a>

      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Monogramme */}
        <Link
          href="/"
          aria-label="AE Weddings — retour à l'accueil"
          className="group flex items-center gap-3 rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-gold/40 bg-gold/10 font-display text-sm font-bold tracking-wider text-gold-light transition-all duration-300 group-hover:border-gold/70 group-hover:bg-gold/15">
            AE
          </span>
          <span className="hidden font-ui text-xs font-semibold uppercase tracking-[0.28em] text-cream sm:block">
            Weddings
          </span>
        </Link>

        {/* Navigation desktop */}
        <nav
          aria-label="Navigation principale"
          className="hidden items-center gap-8 md:flex"
        >
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="font-ui text-[13px] font-medium uppercase tracking-[0.14em] text-muted-foreground transition-colors duration-200 hover:text-gold-light"
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Actions selon l'état d'authentification */}
        <div className="flex items-center gap-2">
          {status === "loading" ? (
            <div
              aria-hidden
              className="h-9 w-44 animate-pulse rounded-full bg-gold/10"
            />
          ) : user ? (
            <>
              <span
                className="hidden max-w-[180px] truncate font-ui text-xs font-semibold uppercase tracking-[0.16em] text-gold-light sm:inline"
                title={user.name ?? user.email}
              >
                {user.name ?? user.email}
              </span>
              <AeButton
                variant="ghost"
                size="sm"
                onClick={() => {
                  void logout().then(() => {
                    toast({
                      title: "À bientôt",
                      description: "Vous êtes déconnecté.",
                    });
                  });
                }}
              >
                Déconnexion
              </AeButton>
              <AeButton
                size="sm"
                onClick={() => {
                  toast({
                    title: "Espace mariage",
                    description:
                      "Votre tableau de bord complet arrive en Phase 3 (chat IA, invités, RSVP).",
                  });
                }}
              >
                Mon espace
              </AeButton>
            </>
          ) : (
            <>
              <AeButton
                variant="ghost"
                size="sm"
                className="hidden sm:inline-flex"
                onClick={() => openDialog("login")}
              >
                Connexion
              </AeButton>
              <AeButton size="sm" onClick={() => openDialog("register")}>
                Créer mon mariage
              </AeButton>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
