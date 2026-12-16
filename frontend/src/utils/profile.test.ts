// @ts-nocheck
import { needsProfileSetup, saveProfile } from "./profile";

describe("onboarding profilo", () => {
  it("solo il flag false esplicito richiede l'onboarding (legacy mai bloccati)", () => {
    expect(needsProfileSetup({ profile_setup_completed: false })).toBe(true);
    expect(needsProfileSetup({ profile_setup_completed: true })).toBe(false);
    expect(needsProfileSetup({})).toBe(false);
    expect(needsProfileSetup(null)).toBe(false);
    expect(needsProfileSetup(undefined)).toBe(false);
  });

  it("saveProfile scrive nome/icona sul backend e aggiorna cache + header", async () => {
    localStorage.setItem("user_token", "token-di-prova-1234567890");
    const saved = { id: "u1", name: "Anna", profileImage: "unicorno", profile_setup_completed: true };
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => saved }));
    const onAuthChanged = jest.fn();
    window.addEventListener("flixit-auth-changed", onAuthChanged);

    const result = await saveProfile({ name: "Anna", profileImage: "unicorno", completeSetup: true });

    expect(result).toEqual(saved);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toContain("/api/auth/profile");
    expect(options.method).toBe("PUT");
    expect(JSON.parse(options.body)).toEqual({
      name: "Anna",
      profileImage: "unicorno",
      profile_setup_completed: true,
    });
    expect(JSON.parse(localStorage.getItem("flixit_current_user_v1")).user).toEqual(saved);
    expect(onAuthChanged).toHaveBeenCalled();
    window.removeEventListener("flixit-auth-changed", onAuthChanged);
  });

  it("saveProfile riporta l'errore del backend", async () => {
    localStorage.setItem("user_token", "token-di-prova-1234567890");
    global.fetch = jest.fn(async () => ({
      ok: false,
      json: async () => ({ detail: "Avatar non valido: scegli un'icona dal catalogo" }),
    }));
    await expect(saveProfile({ profileImage: "https://evil.example/x.png" })).rejects.toThrow("Avatar non valido");
  });
});
