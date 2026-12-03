// @ts-nocheck
/**
 * Titoli che in Italia hanno davvero un'offerta in 4K su una piattaforma ufficiale
 * (elenco aggiornato ogni giorno dal server da JustWatch). Scaricato una volta sola.
 */
import { useEffect, useState } from "react";
import { API_URL } from "src/pages/detail/detailUtils";

const KEY = "dg:uhd-titles:v1";
const MAX_AGE = 12 * 60 * 60 * 1000;
let memory = null;
let pending = null;
const listeners = new Set();

function readCache() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved?.keys && Date.now() - saved.at < MAX_AGE) return new Set(saved.keys);
  } catch {}
  return null;
}

function load() {
  if (memory) return Promise.resolve(memory);
  const cached = readCache();
  if (cached) {
    memory = cached;
    return Promise.resolve(memory);
  }
  if (!pending) {
    pending = fetch(API_URL + "/api/public/uhd-titles", { headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const keys = Array.isArray(data?.keys) ? data.keys : [];
        memory = new Set(keys);
        if (keys.length) {
          try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), keys })); } catch {}
        }
        listeners.forEach((fn) => fn(memory));
        return memory;
      })
      .catch(() => (memory = new Set()))
      .finally(() => { pending = null; });
  }
  return pending;
}

export function uhdKey(type, id) {
  return (type === "tv" ? "tv" : "movie") + ":" + Number(id);
}

export default function useUhdTitles() {
  const [set, setSet] = useState(() => memory || readCache());
  useEffect(() => {
    let alive = true;
    const update = (next) => { if (alive) setSet(next); };
    listeners.add(update);
    load().then(update);
    return () => { alive = false; listeners.delete(update); };
  }, []);
  return set;
}
