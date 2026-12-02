import { create } from "zustand";

/**
 * AE WEDDINGS — Store d'authentification (zustand)
 *
 * État de session (chargé via GET /api/auth/me) + état de la modale
 * d'authentification (ouverte depuis le header et les CTA).
 */

export type AuthUser = {
  id: string;
  email: string;
  name: string | null;
  /** Rôle plateforme : "user" | "manager" | "super_admin". */
  role: string;
};

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

export type AuthDialogMode = "login" | "register";

export type AuthActionError = {
  message: string;
  fieldErrors?: Record<string, string>;
};

interface LoginInput {
  email: string;
  password: string;
}

interface RegisterInput extends LoginInput {
  name: string;
}

interface AuthState {
  user: AuthUser | null;
  status: AuthStatus;
  dialogOpen: boolean;
  dialogMode: AuthDialogMode;

  openDialog: (mode?: AuthDialogMode) => void;
  closeDialog: () => void;
  setDialogMode: (mode: AuthDialogMode) => void;

  fetchMe: () => Promise<void>;
  login: (input: LoginInput) => Promise<AuthActionError | null>;
  register: (input: RegisterInput) => Promise<AuthActionError | null>;
  logout: () => Promise<void>;
}

async function postJson(
  url: string,
  body: unknown
): Promise<{ ok: boolean; data: Record<string, unknown> | null }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as
      | Record<string, unknown>
      | null;
    return { ok: res.ok, data };
  } catch {
    return { ok: false, data: null };
  }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  status: "loading",
  dialogOpen: false,
  dialogMode: "login",

  openDialog: (mode) =>
    set({
      dialogOpen: true,
      dialogMode: mode ?? get().dialogMode,
    }),
  closeDialog: () => set({ dialogOpen: false }),
  setDialogMode: (mode) => set({ dialogMode: mode }),

  fetchMe: async () => {
    try {
      const res = await fetch("/api/auth/me");
      if (res.ok) {
        const data = (await res.json()) as { user: AuthUser };
        set({ user: data.user, status: "authenticated" });
      } else {
        set({ user: null, status: "unauthenticated" });
      }
    } catch {
      set({ user: null, status: "unauthenticated" });
    }
  },

  login: async (input) => {
    const { ok, data } = await postJson("/api/auth/login", input);
    if (!ok) {
      return {
        message:
          (data?.error as string | undefined) ??
          "Connexion impossible. Vérifiez votre connexion et réessayez.",
        fieldErrors: data?.fieldErrors as Record<string, string> | undefined,
      };
    }
    set({
      user: data!.user as AuthUser,
      status: "authenticated",
      dialogOpen: false,
    });
    return null;
  },

  register: async (input) => {
    const { ok, data } = await postJson("/api/auth/register", input);
    if (!ok) {
      return {
        message:
          (data?.error as string | undefined) ??
          "Inscription impossible. Réessayez.",
        fieldErrors: data?.fieldErrors as Record<string, string> | undefined,
      };
    }
    set({
      user: data!.user as AuthUser,
      status: "authenticated",
      dialogOpen: false,
    });
    return null;
  },

  logout: async () => {
    await postJson("/api/auth/logout", {});
    set({ user: null, status: "unauthenticated" });
  },
}));
