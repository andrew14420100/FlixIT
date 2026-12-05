// @ts-nocheck
/**
 * Video YouTube collegati a «Guarda» dal pannello admin (/api/public/watch-video/...).
 * Il video si riproduce nel player ufficiale di YouTube (youtube-nocookie.com).
 */
import { useEffect, useState } from "react";

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

export async function fetchWatchVideo(mediaType, tmdbId, season, episode, signal) {
  const url = mediaType === "tv"
    ? `/api/public/watch-video/tv/${tmdbId}/${season || 1}/${episode || 1}`
    : `/api/public/watch-video/movie/${tmdbId}`;
  try {
    const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.found && YT_ID.test(data.youtube_id || "") ? data.youtube_id : null;
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    return null;
  }
}

/** Per la scheda: il titolo ha un video? Per le serie, il primo episodio disponibile. */
export function useWatchVideoAvailable(mediaType, tmdbId) {
  const [state, setState] = useState({ available: false, season: 1, episode: 1 });
  useEffect(() => {
    setState({ available: false, season: 1, episode: 1 });
    if (!tmdbId) return undefined;
    const controller = new AbortController();
    fetch(`/api/public/watch-video/${mediaType === "tv" ? "tv" : "movie"}/${tmdbId}`, {
      signal: controller.signal, headers: { Accept: "application/json" },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data?.found) return;
        setState({ available: true, season: data.season || 1, episode: data.episode || 1 });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [mediaType, tmdbId]);
  return state;
}

export function youtubeWatchUrl(id, startAt = 0) {
  const params = new URLSearchParams({ autoplay: "1", rel: "0", playsinline: "1", modestbranding: "1", hl: "it", cc_lang_pref: "it" });
  if (startAt > 0) params.set("start", String(Math.floor(startAt)));
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?${params.toString()}`;
}
