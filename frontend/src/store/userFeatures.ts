// @ts-nocheck
/**
 * Avvisi e «Le mie piattaforme», condivisi in tutto il sito.
 * Le piattaforme si salvano anche senza account (nel browser); con l'account anche sul server.
 */
import { create } from "zustand";
import { API_URL } from "src/pages/detail/detailUtils";
import { authHeaders } from "src/hooks/useNotifications";
import { useAuthModal } from "src/store/authModal";
import { setQualityPref } from "src/utils/qualityPreference";

const PLATFORMS_KEY = "dg:my-platforms";
const token = () => { try { return localStorage.getItem("user_token") || ""; } catch { return ""; } };
const readPlatforms = () => { try { return JSON.parse(localStorage.getItem(PLATFORMS_KEY) || "[]"); } catch { return []; } };
export const keyOf = (type, id) => `${type === "tv" ? "tv" : "movie"}:${Number(id)}`;

export const useUserFeatures = create((set, get) => ({
  loaded: false,
  release: [],
  price: [],
  telegram: false,
  platforms: readPlatforms(),
  onlyMine: (() => { try { return localStorage.getItem("dg:only-mine") === "1"; } catch { return false; } })(),
  catalog: [],

  async load(force = false) {
    if (get().loaded && !force) return;
    // «loaded» solo a catalogo arrivato: prima veniva segnato subito e se la
    // richiesta falliva/appendeva la finestra piattaforme restava vuota per
    // sempre (modale apparentemente inerte), senza mai riprovare.
    if (!get().catalog.length) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      fetch(`${API_URL}/api/public/platforms`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d?.items?.length) set({ catalog: d.items, loaded: true }); })
        .catch(() => {})
        .finally(() => clearTimeout(timer));
    } else {
      set({ loaded: true });
    }
    if (!token()) return;
    try {
      const r = await fetch(`${API_URL}/api/user/alerts`, { headers: authHeaders() });
      if (!r.ok) return;
      const d = await r.json();
      const local = readPlatforms();
      const platforms = d.platforms?.length ? d.platforms : local;
      if (!d.platforms?.length && local.length) get().savePlatforms(local);
      set({ release: d.release || [], price: d.price || [], telegram: !!d.telegram, platforms });
      // Qualità dei trailer scelta nell'account: vale anche su questo dispositivo.
      if (d.video_quality) setQualityPref(d.video_quality, { sync: false });
      try { localStorage.setItem(PLATFORMS_KEY, JSON.stringify(platforms)); } catch {}
    } catch {}
  },

  requireLogin() {
    if (token()) return true;
    useAuthModal.getState().openModal("login");
    return false;
  },

  async toggleRelease(item) {
    if (!get().requireLogin()) return;
    const key = keyOf(item.type, item.id);
    const on = get().release.includes(key);
    set({ release: on ? get().release.filter((k) => k !== key) : [...get().release, key] });
    const url = on ? `${API_URL}/api/user/alerts/release/${item.type}/${item.id}` : `${API_URL}/api/user/alerts/release`;
    await fetch(url, { method: on ? "DELETE" : "POST", headers: authHeaders(), body: on ? undefined : JSON.stringify({ type: item.type, tmdbId: item.id, title: item.title }) }).catch(() => {});
  },

  async togglePrice(item) {
    if (!get().requireLogin()) return;
    const key = keyOf(item.type, item.id);
    const on = get().price.some((p) => p.key === key);
    set({ price: on ? get().price.filter((p) => p.key !== key) : [...get().price, { key, title: item.title }] });
    const url = on ? `${API_URL}/api/user/alerts/price/${item.type}/${item.id}` : `${API_URL}/api/user/alerts/price`;
    await fetch(url, {
      method: on ? "DELETE" : "POST", headers: authHeaders(),
      body: on ? undefined : JSON.stringify({ type: item.type, tmdbId: item.id, title: item.title, original_title: item.original_title, year: item.year }),
    }).catch(() => {});
  },

  async linkTelegram() {
    if (!get().requireLogin()) return;
    const win = window.open("about:blank", "_blank");
    try {
      const r = await fetch(`${API_URL}/api/user/telegram/link`, { method: "POST", headers: authHeaders() });
      const d = r.ok ? await r.json() : null;
      if (d?.url) {
        if (win) win.location.href = d.url; else window.location.href = d.url;
        window.setTimeout(() => get().load(true), 20000);
        return;
      }
    } catch {}
    win?.close();
  },

  async savePlatforms(platforms) {
    set({ platforms });
    try { localStorage.setItem(PLATFORMS_KEY, JSON.stringify(platforms)); } catch {}
    if (token()) {
      await fetch(`${API_URL}/api/user/platforms`, { method: "PUT", headers: authHeaders(), body: JSON.stringify({ platforms }) }).catch(() => {});
    }
  },

  setOnlyMine(value) {
    set({ onlyMine: value });
    try { localStorage.setItem("dg:only-mine", value ? "1" : "0"); } catch {}
  },
}));

/* ---------- Piattaforme di ogni titolo (per evidenziare e filtrare) ---------- */
const providerCache = new Map();
const providerWaiters = new Set();
let queue = [];
let timer = 0;

function flush() {
  timer = 0;
  const batch = queue.splice(0, 300);
  if (!batch.length) return;
  fetch(`${API_URL}/api/public/providers`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items: batch.map((k) => ({ type: k.split(":")[0], id: Number(k.split(":")[1]) })) }),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      Object.entries(d?.providers || {}).forEach(([k, v]) => providerCache.set(k, v));
      batch.forEach((k) => { if (!providerCache.has(k)) providerCache.set(k, []); });
      providerWaiters.forEach((fn) => fn());
    })
    .catch(() => {});
  if (queue.length) timer = window.setTimeout(flush, 50);
}

export function requestProviders(keys) {
  keys.forEach((k) => { if (k && !providerCache.has(k) && !queue.includes(k)) queue.push(k); });
  if (queue.length && !timer) timer = window.setTimeout(flush, 120);
}

export function providersOf(key) {
  return providerCache.get(key);
}

export function onProviders(fn) {
  providerWaiters.add(fn);
  return () => providerWaiters.delete(fn);
}
