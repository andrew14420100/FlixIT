/**
 * "La mia lista" e "Mi piace": un solo punto per identificativo, intestazioni e formato dei dati.
 *
 * Senza account la lista appartiene al browser (id casuale "user_…" in localStorage). Con l'accesso
 * fatto si manda anche il token: il server usa l'account, e alla prima richiesta sposta sull'account
 * i titoli salvati prima dal browser (backend: owner_id in server_core.py).
 */
const API_URL = process.env.REACT_APP_BACKEND_URL || "";
const GUEST_KEY = "netflix_user_id";

export function guestId(): string {
  try {
    let id = localStorage.getItem(GUEST_KEY);
    if (!id || !/^user_[a-z0-9]{4,24}$/.test(id)) {
      id = "user_" + Math.random().toString(36).slice(2, 11).padEnd(9, "0");
      localStorage.setItem(GUEST_KEY, id);
    }
    return id;
  } catch {
    return "user_anon";
  }
}

export function libraryHeaders(json = false): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (json) headers["Content-Type"] = "application/json";
  try {
    const token = localStorage.getItem("user_token");
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch {
    /* nessun token */
  }
  return headers;
}

export interface ListEntry {
  tmdbId: number;
  type: "movie" | "tv";
  title: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  added_at?: string;
}

/** Il server salva media_id/media_type; le schede del sito usano tmdbId/type. */
export function toListEntry(row: any): ListEntry {
  return {
    tmdbId: Number(row.media_id ?? row.tmdbId),
    type: (row.media_type ?? row.type) === "tv" ? "tv" : "movie",
    title: row.title || "",
    poster_path: row.poster_path || null,
    backdrop_path: row.backdrop_path || null,
    added_at: row.added_at,
  };
}

export async function fetchMyList(): Promise<ListEntry[]> {
  const res = await fetch(`${API_URL}/api/user/list/${guestId()}`, { headers: libraryHeaders(), cache: "no-store" });
  if (!res.ok) throw new Error(String(res.status));
  const data = await res.json();
  return (data.items || [])
    .map(toListEntry)
    .filter((x: ListEntry) => x.tmdbId > 0)
    .sort((a: ListEntry, b: ListEntry) => String(b.added_at || "").localeCompare(String(a.added_at || "")));
}

export async function isInMyList(type: string, tmdbId: number): Promise<boolean> {
  const res = await fetch(`${API_URL}/api/user/list/check/${guestId()}/${type}/${tmdbId}`, { headers: libraryHeaders(), cache: "no-store" });
  if (!res.ok) throw new Error(String(res.status));
  return !!(await res.json()).in_list;
}

export async function setInMyList(add: boolean, item: { tmdbId: number; type: string; title?: string; poster_path?: string | null; backdrop_path?: string | null }): Promise<boolean> {
  const res = await fetch(`${API_URL}/api/user/list/${add ? "add" : "remove"}`, {
    method: "POST",
    headers: libraryHeaders(true),
    body: JSON.stringify({
      user_id: guestId(),
      media_id: item.tmdbId,
      media_type: item.type,
      title: item.title || "",
      poster_path: item.poster_path || null,
      backdrop_path: item.backdrop_path || null,
    }),
  });
  if (!res.ok) throw new Error(String(res.status));
  return !!(await res.json()).in_list;
}
