// @ts-nocheck
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Component as TitleRequestPage } from "./TitleRequestPage";

const mockOpenModal = jest.fn();
jest.mock("src/store/authModal", () => ({
  useAuthModal: (selector) => selector({ openModal: mockOpenModal }),
}));

const communityItem = {
  id: "r1", title: "Dune - Parte due", year: 2024, media_type: "movie",
  poster_path: "/dune.jpg", status: "in_progress", support_count: 7,
  supported_by_me: false, is_mine: false, public_note: "",
  created_at: "2026-12-10T10:00:00+00:00",
};
const stats = { open: 3, added: 2, in_progress: 1, total: 6, total_support: 9,
  counts: { pending: 2, accepted: 0, in_progress: 1, added: 2, rejected: 1 } };

const jsonResponse = (data, status = 200) => ({
  ok: status >= 200 && status < 300, status, json: async () => data,
});

async function renderPage() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(host);
  await act(async () => { root.render(<TitleRequestPage />); });
  // La lista pubblica parte da un timer (debounce filtri): lascialo scattare.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  return {
    host,
    cleanup: () => {
      act(() => root.unmount());
      host.remove();
      globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
    },
  };
}

beforeEach(() => {
  mockOpenModal.mockClear();
  localStorage.clear();
});
afterEach(() => { jest.restoreAllMocks(); });

test("ospite: hero cerca/invia senza statistiche né muri di testo, già richiesti con login per sostenere", async () => {
  global.fetch = jest.fn(async (url) => {
    if (String(url).startsWith("/api/title-requests?")) {
      return jsonResponse({ items: [communityItem], total: 1, stats });
    }
    return jsonResponse({}, 404);
  });
  const { host, cleanup } = await renderPage();
  try {
    // Vista principale essenziale: cerca/scegli/invia subito, niente
    // statistiche, FAQ o legenda stati.
    expect(host.querySelector('[data-testid="title-request-search"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="title-request-login"]')).not.toBeNull();
    expect(host.textContent).not.toContain("Cosa significano gli stati");
    expect(host.textContent).not.toContain("Richieste aperte");
    // Locandina reale del già richiesto anche sullo sfondo hero.
    expect(host.querySelector(".trq__backdrop-poster")?.getAttribute("src")).toContain("/dune.jpg");
    const card = host.querySelector('[data-testid="title-request-community-r1"]');
    expect(card.textContent).toContain("Dune - Parte due");
    expect(card.textContent).toContain("In lavorazione");
    expect(card.textContent).toContain("7 sostegni");
    const button = host.querySelector('[data-testid="title-request-support-r1"]');
    expect(button.textContent).toContain("Accedi e sostieni");
    await act(async () => { button.click(); });
    expect(mockOpenModal).toHaveBeenCalledWith("login");
    // Nessuna chiamata di sostegno da ospite.
    expect(global.fetch.mock.calls.some(([, opts]) => opts?.method === "POST")).toBe(false);
  } finally { cleanup(); }
});

test("con account: Sostieni chiama l'endpoint e aggiorna pulsante e conteggio", async () => {
  localStorage.setItem("user_token", "token-di-prova");
  global.fetch = jest.fn(async (url, opts = {}) => {
    const path = String(url);
    if (path === "/api/title-requests/r1/support" && opts.method === "POST") {
      return jsonResponse({ ...communityItem, support_count: 8, supported_by_me: true, supported: true });
    }
    if (path.startsWith("/api/title-requests/mine")) return jsonResponse({ items: [], total: 0 });
    if (path.startsWith("/api/title-requests?")) {
      return jsonResponse({ items: [communityItem], total: 1, stats });
    }
    return jsonResponse({}, 404);
  });
  const { host, cleanup } = await renderPage();
  try {
    const button = host.querySelector('[data-testid="title-request-support-r1"]');
    expect(button.textContent).toContain("Sostieni");
    await act(async () => { button.click(); });
    const updated = host.querySelector('[data-testid="title-request-support-r1"]');
    expect(updated.textContent).toContain("Sostenuto");
    expect(updated.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector('[data-testid="title-request-community-r1"]').textContent)
      .toContain("8 sostegni");
    const supportCall = global.fetch.mock.calls.find(([url]) => String(url).includes("/support"));
    expect(supportCall[1].headers.Authorization).toBe("Bearer token-di-prova");
  } finally { cleanup(); }
});

test("lista pubblica in errore: messaggio e pulsante Riprova", async () => {
  global.fetch = jest.fn(async () => jsonResponse({ detail: "Servizio non disponibile" }, 503));
  const { host, cleanup } = await renderPage();
  try {
    const error = host.querySelector('[data-testid="title-request-community-error"]');
    expect(error.textContent).toContain("Servizio non disponibile");
    expect(error.querySelector("button").textContent).toContain("Riprova");
  } finally { cleanup(); }
});
