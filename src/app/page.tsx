import Image from "next/image";
import {
  ArrowRight,
  Bot,
  Check,
  MailCheck,
  Sparkles,
  Users,
} from "lucide-react";

import { SiteHeader } from "@/components/ae/site-header";
import { SiteFooter } from "@/components/ae/site-footer";
import {
  AuthCta,
  AuthDialog,
  AeBadge,
  AeButton,
  AeCard,
  AeCardContent,
  AeCardDescription,
  AeCardHeader,
  AeCardTitle,
  AeDividerOrnate,
  AeFieldHint,
  AeInput,
  AeLabel,
  AeReveal,
  AeSectionHeading,
  AeStagger,
  AeStaggerItem,
  AeTextarea,
} from "@/components/ae";

/**
 * AE WEDDINGS — Landing page "Royal Tech" (Or & Noir)
 * Server Component : les îlots clients (header, animations) sont isolés
 * dans src/components/ae/. Contenu : hero, fonctionnalités, déroulement,
 * vitrine du Design System (Phase 1) et appel à l'action.
 */

/* ------------------------------------------------------------------ */
/* Données de contenu                                                  */
/* ------------------------------------------------------------------ */

const HERO_STATS = [
  { value: "2 min", label: "invitation générée par l'IA" },
  { value: "80 %", label: "de temps de planning gagné" },
  { value: "100 %", label: "des RSVP suivis en direct" },
  { value: "+200", label: "styles d'invitations uniques" },
] as const;

const FEATURES = [
  {
    icon: Bot,
    title: "Agent IA créatif",
    description:
      "Décrivez votre mariage en quelques mots : l'agent compose le thème visuel, rédige les textes et génère le code de votre invitation.",
    bullets: [
      "Génération de designs HTML/CSS",
      "Thèmes sur mesure : couleurs & typographies",
      "Textes d'invitation élégants",
    ],
  },
  {
    icon: Users,
    title: "Invités & plan de salle",
    description:
      "Importez vos listes en masse, assignez les tables et suivez restrictions alimentaires et statuts RSVP en temps réel.",
    bullets: [
      "Ajout en masse de convives",
      "Tables & régimes alimentaires",
      "Statuts RSVP synchronisés",
    ],
  },
  {
    icon: MailCheck,
    title: "Envoi & relances",
    description:
      "Chaque invité reçoit un lien unique, sans compte à créer. Les réponses arrivent en direct dans votre tableau de bord.",
    bullets: [
      "Liens RSVP uniques par invité",
      "Relances automatiques ciblées",
      "Statistiques de réponse détaillées",
    ],
  },
] as const;

const AI_TOOLS = [
  "createWedding",
  "generateInvitationDesign",
  "addGuestsBulk",
  "sendEmails",
  "getWeddingStats",
] as const;

const STEPS = [
  {
    number: "01",
    title: "Décrivez votre mariage",
    description:
      "Couple, date, lieu, ambiance : quelques phrases suffisent pour que l'agent saisisse votre vision.",
  },
  {
    number: "02",
    title: "L'IA compose l'invitation",
    description:
      "Le design est généré, prévisualisé en direct et affiné à la moindre demande, dans votre palette.",
  },
  {
    number: "03",
    title: "Invitez vos hôtes",
    description:
      "Importez la liste des invités et envoyez les emails avec un lien RSVP unique pour chacun.",
  },
  {
    number: "04",
    title: "Suivez chaque réponse",
    description:
      "Tableau de bord temps réel : réponses, tables, budget et relances, sans quitter l'interface.",
  },
] as const;

const PALETTE = [
  { name: "Noir profond", hex: "#050505", className: "bg-ink" },
  { name: "Surface", hex: "#0F0F11", className: "bg-surface" },
  { name: "Or principal", hex: "#D4AF37", className: "bg-gold" },
  { name: "Or clair", hex: "#F3E5AB", className: "bg-gold-light" },
  { name: "Or sombre", hex: "#AA7700", className: "bg-gold-dark" },
  { name: "Blanc cassé", hex: "#F5F5F5", className: "bg-cream" },
] as const;

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />

      <main id="contenu" className="flex-1">
        {/* ============================================================ */}
        {/* HERO                                                         */}
        {/* ============================================================ */}
        <section
          aria-labelledby="hero-title"
          className="grain relative overflow-hidden"
        >
          {/* Image d'ambiance (décorative) */}
          <div aria-hidden className="absolute inset-0">
            <Image
              src="/images/hero-ambient.png"
              alt=""
              fill
              priority
              sizes="100vw"
              className="object-cover opacity-30 [mask-image:linear-gradient(to_bottom,black_0%,rgba(0,0,0,0.55)_55%,transparent_92%)]"
            />
            {/* Halos dorés */}
            <div className="absolute left-1/2 top-[-320px] h-[640px] w-[min(900px,120vw)] -translate-x-1/2 rounded-full bg-gold/10 blur-[140px]" />
            <div className="animate-float absolute -right-40 top-1/3 h-[420px] w-[420px] rounded-full bg-gold-dark/10 blur-[120px]" />
            <div className="animate-float-delayed absolute -left-48 bottom-10 h-[380px] w-[380px] rounded-full bg-gold/5 blur-[110px]" />
            {/* Anneau décoratif */}
            <div className="gold-ring animate-float absolute left-1/2 top-28 h-[520px] w-[520px] -translate-x-1/2 rounded-full opacity-40 [mask-image:radial-gradient(closest-side,transparent_60%,black_63%,black_67%,transparent_70%)]" />
          </div>

          <div className="relative mx-auto max-w-5xl px-4 pb-28 pt-40 text-center sm:px-6 sm:pt-44 lg:px-8">
            <AeReveal>
              <AeBadge>
                <Sparkles aria-hidden />
                SaaS IA pour planners &amp; couples
              </AeBadge>
            </AeReveal>

            <AeReveal delay={0.1}>
              <h1
                id="hero-title"
                className="mt-8 font-display text-[clamp(2.6rem,7vw,5.2rem)] font-black leading-[1.08] tracking-tight text-cream"
              >
                Votre mariage,
                <br />
                <span className="text-gradient-gold">orchestré</span> par
                l&apos;intelligence artificielle
              </h1>
            </AeReveal>

            <AeReveal delay={0.2}>
              <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                AE Weddings conjugue l&apos;exigence d&apos;un wedding planner
                d&apos;exception et la puissance d&apos;un agent IA :
                invitations sur mesure, gestion des invités et RSVP en temps
                réel, dans une interface digne des plus belles réceptions.
              </p>
            </AeReveal>

            <AeReveal delay={0.3}>
              <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
                <AuthCta size="lg">
                  Créer mon mariage
                  <ArrowRight aria-hidden />
                </AuthCta>
                <AeButton variant="outline" size="lg" asChild>
                  <a href="#design-system">Voir le design system</a>
                </AeButton>
              </div>
            </AeReveal>

            <AeReveal delay={0.45}>
              <dl className="mt-16 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {HERO_STATS.map((stat) => (
                  <div
                    key={stat.label}
                    className="glass flex flex-col gap-1.5 rounded-2xl px-5 py-5"
                  >
                    <dd className="order-1 font-display text-2xl font-bold text-gradient-gold sm:text-3xl">
                      {stat.value}
                    </dd>
                    <dt className="order-2 font-ui text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                      {stat.label}
                    </dt>
                  </div>
                ))}
              </dl>
            </AeReveal>
          </div>
        </section>

        {/* ============================================================ */}
        {/* FONCTIONNALITÉS                                              */}
        {/* ============================================================ */}
        <section
          id="fonctionnalites"
          aria-labelledby="features-title"
          className="scroll-mt-16 py-24 sm:py-28"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <AeReveal>
              <AeSectionHeading
                id="features-title"
                eyebrow="Fonctionnalités"
                title={
                  <>
                    Un majordome numérique,{" "}
                    <span className="text-gradient-gold">à votre service</span>
                  </>
                }
                description="Trois piliers pour orchestrer la réception parfaite, pilotés par un agent IA qui exécute réellement vos demandes."
              />
            </AeReveal>

            <AeStagger className="mt-14 grid gap-6 md:grid-cols-3">
              {FEATURES.map((feature) => (
                <AeStaggerItem key={feature.title}>
                  <AeCard hoverable className="h-full">
                    <AeCardHeader>
                      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-gold/30 bg-gold/10 text-gold">
                        <feature.icon aria-hidden className="size-5" />
                      </span>
                      <AeCardTitle>{feature.title}</AeCardTitle>
                      <AeCardDescription>
                        {feature.description}
                      </AeCardDescription>
                    </AeCardHeader>
                    <AeCardContent>
                      <ul className="flex flex-col gap-2.5">
                        {feature.bullets.map((bullet) => (
                          <li
                            key={bullet}
                            className="flex items-start gap-2.5 text-sm text-muted-foreground"
                          >
                            <Check
                              aria-hidden
                              className="mt-0.5 size-4 shrink-0 text-gold"
                            />
                            {bullet}
                          </li>
                        ))}
                      </ul>
                    </AeCardContent>
                  </AeCard>
                </AeStaggerItem>
              ))}
            </AeStagger>

            {/* Tools de l'agent IA (aperçu Phase 3) */}
            <AeReveal delay={0.15}>
              <div className="mt-12 flex flex-col items-center gap-4">
                <p className="font-ui text-[11px] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
                  Les tools de l&apos;agent
                </p>
                <ul className="flex flex-wrap items-center justify-center gap-2.5">
                  {AI_TOOLS.map((tool) => (
                    <li
                      key={tool}
                      className="rounded-full border border-gold/20 bg-surface-2/80 px-3.5 py-1.5 font-mono text-xs text-gold-light/90"
                    >
                      {tool}()
                    </li>
                  ))}
                </ul>
              </div>
            </AeReveal>
          </div>
        </section>

        <AeDividerOrnate className="mx-auto max-w-3xl" />

        {/* ============================================================ */}
        {/* DÉROULEMENT                                                  */}
        {/* ============================================================ */}
        <section
          id="processus"
          aria-labelledby="processus-title"
          className="scroll-mt-16 py-24 sm:py-28"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <AeReveal>
              <AeSectionHeading
                id="processus-title"
                eyebrow="Déroulement"
                title={
                  <>
                    Quatre pas vers{" "}
                    <span className="text-gradient-gold">la réception</span>
                  </>
                }
                description="Un protocole d'orfèvre : de la première conversation avec l'agent au dernier RSVP, tout coule naturellement."
              />
            </AeReveal>

            <AeStagger className="mt-14 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((step) => (
                <AeStaggerItem key={step.number}>
                  <div className="group relative flex h-full flex-col gap-3">
                    <span
                      aria-hidden
                      className="font-display text-5xl font-black text-gradient-gold opacity-80 transition-opacity duration-300 group-hover:opacity-100"
                    >
                      {step.number}
                    </span>
                    <span
                      aria-hidden
                      className="gold-hairline w-16 transition-all duration-300 group-hover:w-24"
                    />
                    <h3 className="font-display text-lg font-semibold tracking-wide text-cream">
                      {step.title}
                    </h3>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {step.description}
                    </p>
                  </div>
                </AeStaggerItem>
              ))}
            </AeStagger>
          </div>
        </section>

        <AeDividerOrnate className="mx-auto max-w-3xl" />

        {/* ============================================================ */}
        {/* DESIGN SYSTEM — VITRINE PHASE 1                              */}
        {/* ============================================================ */}
        <section
          id="design-system"
          aria-labelledby="ds-title"
          className="scroll-mt-16 py-24 sm:py-28"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <AeReveal>
              <AeSectionHeading
                id="ds-title"
                eyebrow="Design System — Phase 1"
                title={
                  <>
                    Les fondations{" "}
                    <span className="text-gradient-gold">Or &amp; Noir</span>
                  </>
                }
                description="Tokens, typographies et composants de base de la bibliothèque « Royal Tech » : chaque élément ci-dessous est un composant réutilisable de src/components/ae."
              />
            </AeReveal>

            <div className="mt-14 grid gap-6 lg:grid-cols-2">
              {/* Palette */}
              <AeReveal>
                <AeCard className="h-full">
                  <AeCardHeader>
                    <h3 className="font-ui text-xs font-semibold uppercase tracking-[0.24em] text-gold">
                      Palette
                    </h3>
                    <AeCardDescription>
                      Six tokens de couleur, du noir profond à l&apos;or clair.
                    </AeCardDescription>
                  </AeCardHeader>
                  <AeCardContent>
                    <ul className="grid grid-cols-3 gap-3">
                      {PALETTE.map((swatch) => (
                        <li key={swatch.hex} className="flex flex-col gap-2">
                          <span
                            aria-hidden
                            className={`h-14 rounded-lg border border-gold/15 ${swatch.className}`}
                          />
                          <span className="text-[11px] font-medium text-cream">
                            {swatch.name}
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {swatch.hex}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </AeCardContent>
                </AeCard>
              </AeReveal>

              {/* Typographie */}
              <AeReveal delay={0.05}>
                <AeCard className="h-full">
                  <AeCardHeader>
                    <h3 className="font-ui text-xs font-semibold uppercase tracking-[0.24em] text-gold">
                      Typographie
                    </h3>
                    <AeCardDescription>
                      Trois familles, trois rôles : display, corps de texte,
                      interface.
                    </AeCardDescription>
                  </AeCardHeader>
                  <AeCardContent className="flex flex-col gap-5">
                    <div className="flex items-center gap-5">
                      <span
                        aria-hidden
                        className="font-display text-4xl font-bold text-cream"
                      >
                        Aa
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-cream">
                          Cinzel — Display
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Titres nobles · 400 à 900
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-5">
                      <span
                        aria-hidden
                        className="font-sans text-4xl font-bold text-cream"
                      >
                        Aa
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-cream">
                          Inter — Corps
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Texte courant · 400 à 700
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-5">
                      <span
                        aria-hidden
                        className="font-ui text-4xl font-bold uppercase text-cream"
                      >
                        Aa
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-cream">
                          Montserrat — Interface
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Boutons &amp; labels · majuscules espacées
                        </p>
                      </div>
                    </div>
                  </AeCardContent>
                </AeCard>
              </AeReveal>

              {/* Boutons */}
              <AeReveal>
                <AeCard className="h-full">
                  <AeCardHeader>
                    <h3 className="font-ui text-xs font-semibold uppercase tracking-[0.24em] text-gold">
                      Boutons
                    </h3>
                    <AeCardDescription>
                      Variantes : primary (dégradé or + brillance), outline,
                      ghost, dark, link.
                    </AeCardDescription>
                  </AeCardHeader>
                  <AeCardContent className="flex flex-wrap items-center gap-3">
                    <AeButton>Créer mon mariage</AeButton>
                    <AeButton variant="outline">Découvrir</AeButton>
                    <AeButton variant="ghost">En savoir plus</AeButton>
                    <AeButton variant="dark">Télécharger</AeButton>
                    <AeButton variant="link">Voir la documentation</AeButton>
                    <AeButton size="sm" variant="outline">
                      Petit
                    </AeButton>
                    <AeButton size="lg">Grand</AeButton>
                    <AeButton size="xl">Très grand</AeButton>
                    <AeButton disabled>Indisponible</AeButton>
                  </AeCardContent>
                </AeCard>
              </AeReveal>

              {/* Champs & badges */}
              <AeReveal delay={0.05}>
                <AeCard className="h-full">
                  <AeCardHeader>
                    <h3 className="font-ui text-xs font-semibold uppercase tracking-[0.24em] text-gold">
                      Champs &amp; étiquettes
                    </h3>
                    <AeCardDescription>
                      Saisies dark mode, focus or, badges d&apos;état RSVP.
                    </AeCardDescription>
                  </AeCardHeader>
                  <AeCardContent className="flex flex-col gap-5">
                    <div className="flex flex-col gap-2">
                      <AeLabel htmlFor="demo-noms">Noms des mariés</AeLabel>
                      <AeInput
                        id="demo-noms"
                        placeholder="Jeanne & Laurent"
                        aria-describedby="demo-noms-hint"
                      />
                      <AeFieldHint id="demo-noms-hint">
                        Utilisé dans les invitations générées.
                      </AeFieldHint>
                    </div>
                    <div className="flex flex-col gap-2">
                      <AeLabel htmlFor="demo-message">
                        Message aux invités
                      </AeLabel>
                      <AeTextarea
                        id="demo-message"
                        placeholder="Un mot pour vos hôtes…"
                        rows={3}
                      />
                    </div>
                    <div className="flex flex-wrap gap-2.5">
                      <AeBadge>RSVP confirmé</AeBadge>
                      <AeBadge variant="solid">Nouveau</AeBadge>
                      <AeBadge variant="outline">En attente</AeBadge>
                      <AeBadge variant="muted">Brouillon</AeBadge>
                    </div>
                  </AeCardContent>
                </AeCard>
              </AeReveal>

              {/* Cartes glassmorphism */}
              <AeReveal className="lg:col-span-2">
                <AeCard variant="glow">
                  <AeCardHeader>
                    <h3 className="font-ui text-xs font-semibold uppercase tracking-[0.24em] text-gold">
                      Cartes glassmorphism
                    </h3>
                    <AeCardDescription>
                      Verre dépoli, bordure or 20 %, halo lumineux — la
                      signature des panneaux AE Weddings.
                    </AeCardDescription>
                  </AeCardHeader>
                  <AeCardContent className="grid gap-4 sm:grid-cols-3">
                    <AeCard variant="solid" hoverable className="p-5">
                      <p className="font-display text-sm font-semibold text-cream">
                        Variante solid
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                        Surface pleine pour le contenu dense du dashboard.
                      </p>
                    </AeCard>
                    <AeCard variant="glass" hoverable className="p-5">
                      <p className="font-display text-sm font-semibold text-cream">
                        Variante glass
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                        Translucide, au-dessus des images d&apos;ambiance.
                      </p>
                    </AeCard>
                    <AeCard variant="glow" hoverable className="p-5">
                      <p className="font-display text-sm font-semibold text-cream">
                        Variante glow
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                        Halo or prononcé pour les mises en avant.
                      </p>
                    </AeCard>
                  </AeCardContent>
                </AeCard>
              </AeReveal>
            </div>
          </div>
        </section>

        {/* ============================================================ */}
        {/* APPEL À L'ACTION                                             */}
        {/* ============================================================ */}
        <section id="cta" aria-labelledby="cta-title" className="scroll-mt-16 px-4 pb-24 sm:px-6 sm:pb-28 lg:px-8">
          <AeReveal>
            <div className="glass relative mx-auto max-w-5xl overflow-hidden rounded-3xl px-6 py-16 text-center sm:px-12">
              <div aria-hidden className="pointer-events-none absolute inset-0">
                <div className="absolute left-1/2 top-[-180px] h-[360px] w-[560px] -translate-x-1/2 rounded-full bg-gold/15 blur-[110px]" />
                <span className="gold-hairline absolute inset-x-12 top-0" />
                <span className="gold-hairline absolute inset-x-12 bottom-0" />
              </div>
              <div className="relative">
                <AeBadge variant="solid">
                  <Sparkles aria-hidden />
                  Accès anticipé
                </AeBadge>
                <h2
                  id="cta-title"
                  className="mt-6 font-display text-[clamp(1.9rem,4.5vw,3.2rem)] font-bold leading-tight text-cream"
                >
                  Prêt à orchestrer{" "}
                  <span className="text-gradient-gold">le mariage parfait</span>{" "}
                  ?
                </h2>
                <p className="mx-auto mt-4 max-w-xl text-base text-muted-foreground">
                  Créez votre premier mariage en moins de deux minutes et
                  laissez l&apos;agent composer une invitation digne de votre
                  journée.
                </p>
                <div className="mt-8 flex justify-center">
                  <AuthCta size="xl">
                    Commencer gratuitement
                    <ArrowRight aria-hidden />
                  </AuthCta>
                </div>
                <p className="mt-5 text-xs text-muted-foreground/80">
                  Sans carte bancaire · Données isolées par mariage · RSVP en
                  temps réel
                </p>
              </div>
            </div>
          </AeReveal>
        </section>
      </main>

      <AuthDialog />
      <SiteFooter />
    </div>
  );
}
