/**
 * AE WEDDINGS — Tests de la protection CSRF (Étape 4)
 *
 * Exigence d'acceptation : « un POST sans token échoue ». Ce test couvre la
 * décision COMPLÈTE du middleware via la fonction pure `enforceCsrf` (mutante
 * + hors allowlist + double-submit invalide → BLOQUÉ), ainsi que le
 * comportement de l'allowlist (SSE IA, portail public) et la comparaison
 * timing-safe.
 *
 * Aucune base de données requise : logique pure, sans imports Node.
 */

import { describe, expect, test } from "vitest";

import {
  CSRF_COOKIE_NAME,
  CSRF_EXEMPT_PATHS,
  CSRF_EXEMPT_PREFIXES,
  CSRF_HEADER_NAME,
  MUTATING_METHODS,
  enforceCsrf,
  generateCsrfToken,
  readCookieFromRequest,
  shouldEnforceCsrf,
  timingSafeEqualStr,
  verifyCsrf,
} from "@/lib/csrf";

describe("CSRF — exigence : un POST sans token échoue", () => {
  test("POST sans cookie ni header est BLOQUÉ (enforceCsrf)", () => {
    expect(enforceCsrf("POST", "/api/weddings/abc", undefined, undefined)).toBe(
      true
    );
  });

  test("POST avec cookie mais SANS header est BLOQUÉ", () => {
    expect(enforceCsrf("POST", "/api/weddings/abc", "tok", null)).toBe(true);
  });

  test("POST avec header mais SANS cookie est BLOQUÉ", () => {
    expect(enforceCsrf("POST", "/api/weddings/abc", undefined, "tok")).toBe(
      true
    );
  });

  test("POST avec header ≠ cookie est BLOQUÉ (double-submit violé)", () => {
    expect(enforceCsrf("POST", "/api/weddings/abc", "tok-a", "tok-b")).toBe(
      true
    );
  });

  test("DELETE sans token est BLOQUÉ (toute méthode mutante)", () => {
    expect(enforceCsrf("DELETE", "/api/admin/weddings/x/manager", undefined, undefined)).toBe(true);
    expect(enforceCsrf("PATCH", "/api/weddings/x", undefined, undefined)).toBe(true);
    expect(enforceCsrf("PUT", "/api/weddings/x", undefined, undefined)).toBe(true);
  });

  test("POST avec cookie = header PASSES (requête légitime)", () => {
    const token = generateCsrfToken();
    expect(enforceCsrf("POST", "/api/weddings/abc", token, token)).toBe(false);
  });
});

describe("CSRF — allowlist (shouldEnforceCsrf)", () => {
  test("SSE du Studio IA /api/chat est EXEMPTÉ (correspondance EXACTE)", () => {
    expect(shouldEnforceCsrf("POST", "/api/chat")).toBe(false);
  });

  test("l'exemption exacte NE fuite PAS vers les sous-chemins ou homonymes", () => {
    // /api/chatbot (futur) et /api/chat/x restent PROTÉGÉS :
    expect(shouldEnforceCsrf("POST", "/api/chatbot/x")).toBe(true);
    expect(shouldEnforceCsrf("POST", "/api/chat/x")).toBe(true);
  });

  test("portail public /api/m/… est EXEMPTÉ (RSVP + recherche)", () => {
    expect(
      shouldEnforceCsrf("POST", "/api/m/demo-abc/invitation/tok-xyz/rsvp")
    ).toBe(false);
    expect(shouldEnforceCsrf("POST", "/api/m/demo-abc/invitation/search")).toBe(
      false
    );
    expect(shouldEnforceCsrf("GET", "/api/m/demo-abc")).toBe(false);
  });

  test("l'allowlist préfixe NE fuite PAS au-delà du préfixe exact", () => {
    // Un chemin qui COMMENCE par /api/m mais n'est pas le portail reste
    // protégé (préfixe "/api/m/" exige le slash final).
    expect(shouldEnforceCsrf("POST", "/api/media/x")).toBe(true);
    expect(shouldEnforceCsrf("POST", "/api/manager/x")).toBe(true);
  });

  test("les méthodes non mutantes (GET/HEAD/OPTIONS) ne sont jamais bloquées", () => {
    expect(shouldEnforceCsrf("GET", "/api/weddings")).toBe(false);
    expect(shouldEnforceCsrf("HEAD", "/api/weddings")).toBe(false);
    expect(shouldEnforceCsrf("OPTIONS", "/api/weddings")).toBe(false);
  });
});

describe("CSRF — verifyCsrf & timingSafeEqualStr", () => {
  test("double-submit strict : les deux valeurs sont requises", () => {
    expect(verifyCsrf(undefined, "tok")).toBe(false);
    expect(verifyCsrf("tok", undefined)).toBe(false);
    expect(verifyCsrf("", "tok")).toBe(false);
    expect(verifyCsrf("tok", "")).toBe(false);
    expect(verifyCsrf("tok", "tok")).toBe(true);
  });

  test("comparaison timing-safe : égalité et inégalité exactes", () => {
    expect(timingSafeEqualStr("abc", "abc")).toBe(true);
    expect(timingSafeEqualStr("abc", "abd")).toBe(false);
    expect(timingSafeEqualStr("abc", "abcd")).toBe(false);
    expect(timingSafeEqualStr("", "")).toBe(true);
  });

  test("generateCsrfToken produit des UUID v4 distincts", () => {
    const a = generateCsrfToken();
    const b = generateCsrfToken();
    expect(a).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
    expect(b).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
    expect(a).not.toBe(b);
  });
});

describe("CSRF — readCookieFromRequest (défense en profondeur route handlers)", () => {
  test("lit le cookie csrf-token depuis l'en-tête Cookie brut", () => {
    const request = new Request("https://ae.test/api/x", {
      method: "POST",
      headers: {
        cookie: `session=abc123; ${CSRF_COOKIE_NAME}=tok-456; other=zzz`,
        [CSRF_HEADER_NAME]: "tok-456",
      },
    });
    expect(readCookieFromRequest(request, CSRF_COOKIE_NAME)).toBe("tok-456");
    expect(readCookieFromRequest(request, "session")).toBe("abc123");
    expect(readCookieFromRequest(request, "absent")).toBeUndefined();
  });

  test("requête sans en-tête Cookie → undefined (POST sans token échoue aussi ici)", () => {
    const request = new Request("https://ae.test/api/x", { method: "POST" });
    expect(readCookieFromRequest(request, CSRF_COOKIE_NAME)).toBeUndefined();
  });
});

describe("CSRF — constantes publiques stables (contrat client/serveur)", () => {
  test("noms du cookie et du header conformes à la spécification", () => {
    expect(CSRF_COOKIE_NAME).toBe("csrf-token");
    expect(CSRF_HEADER_NAME).toBe("x-csrf-token");
    expect([...MUTATING_METHODS].sort()).toEqual(
      ["DELETE", "PATCH", "POST", "PUT"]
    );
    expect(CSRF_EXEMPT_PATHS).toEqual(["/api/chat"]);
    expect(CSRF_EXEMPT_PREFIXES).toEqual(["/api/m/"]);
  });
});
