// @ts-nocheck
import { create } from "zustand";

/** Accesso e registrazione ora sono pagine (/accedi, /registrati), non più una finestra. */
function goToAuthPage(mode = "login") {
  if (typeof window === "undefined") return;
  const here = window.location.pathname + window.location.search;
  const base = mode === "register" ? "/registrati" : "/accedi";
  const next = here.startsWith("/accedi") || here.startsWith("/registrati") ? "/" : here;
  const target = base + (next && next !== "/" ? `?next=${encodeURIComponent(next)}` : "");
  import("src/routes")
    .then((m) => m.default.navigate(target))
    .catch(() => window.location.assign(target));
}

export const useAuthModal = create((set) => ({
  open: false,
  mode: "login",
  openModal: (mode = "login") => {
    set({ open: false, mode });
    goToAuthPage(mode);
  },
  setMode: (mode) => set({ mode }),
  close: () => set({ open: false }),
}));
