"use client";

import * as React from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";

import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  loginSchema,
  registerSchema,
  zodFieldErrors,
  type LoginInput,
  type RegisterInput,
} from "@/lib/validators";
import {
  useAuthStore,
  type AuthActionError,
  type AuthDialogMode,
} from "@/stores/auth-store";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";

import { AeButton } from "./ae-button";
import { AeFieldHint, AeInput, AeLabel } from "./ae-input";

/**
 * AE WEDDINGS — Modale d'authentification
 *
 * Deux onglets (Connexion / Inscription) partageant le style "Royal Tech".
 * Validation zod partagée avec les routes API (src/lib/validators.ts),
 * erreurs de champ serveur fusionnées, états de chargement, toasts.
 * Le focus, la restauration et le piège de focus sont gérés par Radix Dialog.
 */

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      className="text-xs font-medium text-destructive"
    >
      {message}
    </p>
  );
}

function GlobalError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
    >
      {message}
    </div>
  );
}

function PasswordToggle({
  visible,
  onToggle,
}: {
  visible: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
      className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:text-gold-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {visible ? (
        <EyeOff aria-hidden className="size-4" />
      ) : (
        <Eye aria-hidden className="size-4" />
      )}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Connexion                                                           */
/* ------------------------------------------------------------------ */

function LoginForm() {
  const login = useAuthStore((s) => s.login);
  const { toast } = useToast();

  const [values, setValues] = React.useState<LoginInput>({
    email: "",
    password: "",
  });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [globalError, setGlobalError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setGlobalError(null);
    setErrors({});

    const parsed = loginSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }

    setSubmitting(true);
    const result: AuthActionError | null = await login(parsed.data);
    setSubmitting(false);

    if (result) {
      setGlobalError(result.message);
      if (result.fieldErrors) setErrors(result.fieldErrors);
      return;
    }
    toast({
      title: "Bienvenue",
      description: "Vous êtes connecté à AE Weddings.",
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <GlobalError message={globalError} />

      <div className="flex flex-col gap-2">
        <AeLabel htmlFor="login-email">Email</AeLabel>
        <AeInput
          id="login-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="vous@exemple.com"
          value={values.email}
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? "login-email-error" : undefined}
          onChange={(e) =>
            setValues((v) => ({ ...v, email: e.target.value }))
          }
        />
        <FieldError id="login-email-error" message={errors.email} />
      </div>

      <div className="flex flex-col gap-2">
        <AeLabel htmlFor="login-password">Mot de passe</AeLabel>
        <div className="relative">
          <AeInput
            id="login-password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="••••••••"
            className="pr-11"
            value={values.password}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={
              errors.password ? "login-password-error" : undefined
            }
            onChange={(e) =>
              setValues((v) => ({ ...v, password: e.target.value }))
            }
          />
          <PasswordToggle
            visible={showPassword}
            onToggle={() => setShowPassword((v) => !v)}
          />
        </div>
        <FieldError id="login-password-error" message={errors.password} />
      </div>

      <AeButton type="submit" size="lg" className="mt-2 w-full" disabled={submitting}>
        {submitting ? (
          <>
            <Loader2 aria-hidden className="animate-spin" />
            Connexion…
          </>
        ) : (
          "Se connecter"
        )}
      </AeButton>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Inscription                                                         */
/* ------------------------------------------------------------------ */

function RegisterForm() {
  const register = useAuthStore((s) => s.register);
  const { toast } = useToast();

  const [values, setValues] = React.useState<RegisterInput>({
    name: "",
    email: "",
    password: "",
  });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [globalError, setGlobalError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setGlobalError(null);
    setErrors({});

    const parsed = registerSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }

    setSubmitting(true);
    const result: AuthActionError | null = await register(parsed.data);
    setSubmitting(false);

    if (result) {
      setGlobalError(result.message);
      if (result.fieldErrors) setErrors(result.fieldErrors);
      return;
    }
    toast({
      title: "Compte créé",
      description: `Bienvenue ${parsed.data.name} — votre espace est prêt.`,
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <GlobalError message={globalError} />

      <div className="flex flex-col gap-2">
        <AeLabel htmlFor="register-name">Noms des mariés / société</AeLabel>
        <AeInput
          id="register-name"
          name="name"
          type="text"
          autoComplete="name"
          placeholder="Jeanne & Laurent"
          value={values.name}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? "register-name-error" : undefined}
          onChange={(e) =>
            setValues((v) => ({ ...v, name: e.target.value }))
          }
        />
        <FieldError id="register-name-error" message={errors.name} />
      </div>

      <div className="flex flex-col gap-2">
        <AeLabel htmlFor="register-email">Email</AeLabel>
        <AeInput
          id="register-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="vous@exemple.com"
          value={values.email}
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? "register-email-error" : undefined}
          onChange={(e) =>
            setValues((v) => ({ ...v, email: e.target.value }))
          }
        />
        <FieldError id="register-email-error" message={errors.email} />
      </div>

      <div className="flex flex-col gap-2">
        <AeLabel htmlFor="register-password">Mot de passe</AeLabel>
        <div className="relative">
          <AeInput
            id="register-password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            placeholder="••••••••"
            className="pr-11"
            value={values.password}
            aria-invalid={Boolean(errors.password)}
            aria-describedby="register-password-hint"
            onChange={(e) =>
              setValues((v) => ({ ...v, password: e.target.value }))
            }
          />
          <PasswordToggle
            visible={showPassword}
            onToggle={() => setShowPassword((v) => !v)}
          />
        </div>
        <AeFieldHint id="register-password-hint">
          8 caractères minimum.
        </AeFieldHint>
        <FieldError id="register-password-error" message={errors.password} />
      </div>

      <AeButton type="submit" size="lg" className="mt-2 w-full" disabled={submitting}>
        {submitting ? (
          <>
            <Loader2 aria-hidden className="animate-spin" />
            Création du compte…
          </>
        ) : (
          "Créer mon compte"
        )}
      </AeButton>
      <p className="text-center text-[11px] leading-relaxed text-muted-foreground/70">
        En créant un compte, vous acceptez les CGU et la politique de
        confidentialité d&apos;AE Weddings.
      </p>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Modale                                                              */
/* ------------------------------------------------------------------ */

export function AuthDialog() {
  const dialogOpen = useAuthStore((s) => s.dialogOpen);
  const dialogMode = useAuthStore((s) => s.dialogMode);
  const setDialogMode = useAuthStore((s) => s.setDialogMode);
  const closeDialog = useAuthStore((s) => s.closeDialog);

  return (
    <Dialog
      open={dialogOpen}
      onOpenChange={(open) => {
        if (!open) closeDialog();
      }}
    >
      <DialogContent
        className={cn(
          "glass gap-0 overflow-hidden rounded-3xl border-gold/30 bg-[#0b0b0d]/95 p-0",
          "shadow-[0_24px_80px_rgba(0,0,0,0.7)] sm:max-w-md",
          "[&>button]:rounded-full [&>button]:border [&>button]:border-gold/30 [&>button]:bg-gold/10 [&>button]:text-gold-light"
        )}
      >
        {/* Décor */}
        <span
          aria-hidden
          className="gold-hairline absolute inset-x-10 top-0 z-10"
        />
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute left-1/2 top-[-120px] h-[280px] w-[420px] -translate-x-1/2 rounded-full bg-gold/10 blur-[90px]" />
        </div>

        <DialogHeader className="relative items-center gap-3 p-8 pb-0 text-center sm:text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-gold/40 bg-gold/10 font-display text-base font-bold tracking-wider text-gold-light">
            AE
          </span>
          <DialogTitle className="font-display text-2xl font-bold leading-snug text-cream">
            {dialogMode === "login"
              ? "Heureux de vous revoir"
              : "Bienvenue chez AE Weddings"}
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            {dialogMode === "login"
              ? "Connectez-vous pour rejoindre vos mariages et vos invités."
              : "Créez votre compte et orchestrez votre premier mariage en quelques minutes."}
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={dialogMode}
          onValueChange={(value) => setDialogMode(value as AuthDialogMode)}
          className="relative"
        >
          <TabsList className="mx-8 mt-6 grid h-11 w-[calc(100%-4rem)] grid-cols-2 rounded-full border border-gold/15 bg-surface-2/80 p-1">
            <TabsTrigger
              value="login"
              className="rounded-full font-ui text-[13px] font-semibold uppercase tracking-[0.14em] text-muted-foreground data-[state=active]:bg-gold/15 data-[state=active]:text-gold-light"
            >
              Connexion
            </TabsTrigger>
            <TabsTrigger
              value="register"
              className="rounded-full font-ui text-[13px] font-semibold uppercase tracking-[0.14em] text-muted-foreground data-[state=active]:bg-gold/15 data-[state=active]:text-gold-light"
            >
              Inscription
            </TabsTrigger>
          </TabsList>
          <TabsContent value="login" className="p-8 pt-6 outline-none">
            <LoginForm />
          </TabsContent>
          <TabsContent value="register" className="p-8 pt-6 outline-none">
            <RegisterForm />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
