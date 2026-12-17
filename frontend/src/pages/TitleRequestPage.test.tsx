// @ts-nocheck
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Component as TitleRequestPage, railPosters } from "./TitleRequestPage";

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

test("ospite: una sola azione cerca/scegli/invia, niente muri, già richiesti chiari con Sostieni", async () => {
  global.fetch = jest.fn(async (url) => {
    if (String(url).startsWith("/api/title-requests?")) {
      return jsonResponse({ items: [communityItem], total: 1, stats });
    }
    return jsonResponse({}, 404);
  });
  const { host, cleanup } = await renderPage();
  try {
    // Una sola azione principale in alto: cerca, poi invia. Niente
    // collage di locandine, passi, statistiche, FAQ, legenda o filtri
    // multipli (stato/tipo/ordinamento) che confondono.
    expect(host.querySelector('[data-testid="title-request-search"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="title-request-login"]').textContent).toContain("Accedi per inviare");
    expect(host.querySelector(".trq__backdrop-poster")).toBeNull();
    expect(host.querySelector(".trq__steps")).toBeNull();
    expect(host.textContent).not.toContain("Cosa significano gli stati");
    expect(host.textContent).not.toContain("Richieste aperte");
    expect(host.querySelector('[data-testid="title-request-community-status"]')).toBeNull();
    expect(host.querySelector('[data-testid="title-request-community-type"]')).toBeNull();
    // Già richiesti: due scelte chiare, ricerca e ordinamento discreto.
    expect(host.querySelector('[data-testid="title-request-community-open"]').textContent).toContain("Da sostenere");
    expect(host.querySelector('[data-testid="title-request-community-added"]').textContent).toContain("In catalogo");
    expect(host.querySelector('[data-testid="title-request-community-search"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="title-request-community-sort"]')).not.toBeNull();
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

test("con account: cerca, scegli il risultato e invia (pulsante attivo solo dopo la scelta)", async () => {
  localStorage.setItem("user_token", "token-di-prova");
  global.fetch = jest.fn(async (url, opts = {}) => {
    const path = String(url);
    if (path.startsWith("/api/tmdb/search/multi")) {
      return jsonResponse({ results: [{ id: 438631, media_type: "movie", title: "Dune", release_date: "2021-09-15", poster_path: "/dune1.jpg" }] });
    }
    if (path === "/api/title-requests" && opts.method === "POST") {
      return jsonResponse({ item: { id: "r2", title: "Dune", support_count: 1 } }, 201);
    }
    if (path.startsWith("/api/title-requests/mine")) return jsonResponse({ items: [], total: 0 });
    if (path.startsWith("/api/title-requests?")) return jsonResponse({ items: [], total: 0, stats });
    return jsonResponse({}, 404);
  });
  const { host, cleanup } = await renderPage();
  try {
    const submit = host.querySelector('[data-testid="title-request-submit"]');
    expect(submit.disabled).toBe(true);
    const search = host.querySelector('[data-testid="title-request-search"]');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    await act(async () => {
      setter.call(search, "Dune");
      search.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 450));
    });
    const result = host.querySelector('[data-testid="title-request-result-438631"]');
    expect(result).not.toBeNull();
    expect(result.textContent).toContain("Scegli");
    await act(async () => { result.click(); });
    expect(host.querySelector('[data-testid="title-request-selected"]').textContent).toContain("Dune");
    expect(host.querySelector('[data-testid="title-request-submit"]').disabled).toBe(false);
    await act(async () => { host.querySelector('[data-testid="title-request-submit"]').click(); });
    const post = global.fetch.mock.calls.find(([url, opts]) => String(url) === "/api/title-requests" && opts?.method === "POST");
    expect(JSON.parse(post[1].body)).toMatchObject({ title: "Dune", media_type: "movie", tmdb_id: 438631 });
    expect(host.querySelector('[data-testid="title-request-banner"]').textContent).toContain("Richiesta inviata");
  } finally { cleanup(); }
});

test("locandine laterali: reali da già richiesti + catalogo, deduplicate, azione in primo piano", async () => {
  expect(railPosters(
    [{ poster_path: "/catalogo.jpg" }, { poster_path: "/dune.jpg" }, {}],
    [{ poster_path: "/dune.jpg" }],
  )).toEqual([
    "https://image.tmdb.org/t/p/w342/dune.jpg",
    "https://image.tmdb.org/t/p/w342/catalogo.jpg",
  ]);
  global.fetch = jest.fn(async (url) => {
    const path = String(url);
    if (path.startsWith("/api/public/archive")) {
      return jsonResponse({ items: [
        { poster_path: "/uno.jpg" }, { poster_path: "/due.jpg" },
        { poster_path: "/tre.jpg" }, { poster_path: "/quattro.jpg" },
      ] });
    }
    if (path.startsWith("/api/title-requests?")) {
      return jsonResponse({ items: [communityItem], total: 1, stats });
    }
    return jsonResponse({}, 404);
  });
  const { host, cleanup } = await renderPage();
  try {
    for (const side of ["left", "right"]) {
      const rail = host.querySelector(`[data-testid="title-request-rail-${side}"]`);
      expect(rail).not.toBeNull();
      expect(rail.getAttribute("aria-hidden")).toBe("true");
      const imgs = [...rail.querySelectorAll("img")].map((img) => img.getAttribute("src"));
      expect(imgs.length).toBeGreaterThan(3);
      expect(imgs.some((src) => src.includes("/dune.jpg") || src.includes("/uno.jpg"))).toBe(true);
    }
    // Striscia telefono presente e scopo/azione chiarissimi in alto.
    expect(host.querySelector('[data-testid="title-request-strip"]')).not.toBeNull();
    expect(host.querySelector("h1").textContent).toContain("Manca un film o una serie?");
    expect(host.querySelector('[data-testid="title-request-search"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="title-request-support-r1"]').textContent)
      .toContain("sostieni");
  } finally { cleanup(); }
});
