// @ts-nocheck
/**
 * Playlist video della scheda (backend: services/video_playlist.py).
 * Se il backend non ha ancora l'endpoint o fallisce, `failed` è vero e la scheda usa i dati di prima.
 * Se il calcolo è in corso (`pending`), si richiede una seconda volta dopo qualche secondo.
 */
import { useEffect, useState } from "react";

const API_URL = process.env.REACT_APP_BACKEND_URL || "";
const memo = new Map();

export default function useVideoPlaylist(typeSlug, mediaId) {
  const key = typeSlug + ":" + mediaId;
  const [state, setState] = useState(() => memo.get(key) || { loading: true, items: [], links: [], failed: false });

  useEffect(() => {
    if (!mediaId) return undefined;
    let alive = true;
    let timer = 0;
    const cached = memo.get(key);
    if (cached && !cached.pending) { setState(cached); return undefined; }
    setState(cached || { loading: true, items: [], links: [], failed: false });

    const load = async (wait, attempt) => {
      try {
        const res = await fetch(`${API_URL}/api/public/videos/${typeSlug}/${mediaId}?wait=${wait}`, { headers: { Accept: "application/json" } });
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        const next = { loading: false, items: data.items || [], links: data.links || [], pending: !!data.pending, failed: false };
        memo.set(key, next);
        if (!alive) return;
        setState(next);
        if (next.pending && attempt < 2) timer = window.setTimeout(() => load(20, attempt + 1), 4000);
      } catch {
        if (alive) setState({ loading: false, items: [], links: [], failed: true });
      }
    };
    load(8, 0);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [key, typeSlug, mediaId]);

  return state;
}
