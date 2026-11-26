// @ts-nocheck
/**
 * Dati extra della scheda (TMDB): crediti per la colonna destra della hero,
 * voto e video (trailer, teaser, clip) per la sezione "Trailer e video".
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { API_ENDPOINT_URL, TMDB_V3_API_KEY } from "src/constant";
import { youTubeThumb } from "./imageQuality";

const TYPE_RANK = { Trailer: 0, Teaser: 1, Clip: 2, Featurette: 3, "Behind the Scenes": 4, Bloopers: 5 };
const TYPE_LABEL = {
  Trailer: "Trailer",
  Teaser: "Teaser",
  Clip: "Clip",
  Featurette: "Featurette",
  "Behind the Scenes": "Dietro le quinte",
  Bloopers: "Bloopers",
};

function languageName(code) {
  const value = String(code || "").trim().toLowerCase();
  if (!value) return "";
  try {
    const name = new Intl.DisplayNames(["it"], { type: "language" }).of(value) || "";
    return name ? name.charAt(0).toUpperCase() + name.slice(1) : "";
  } catch {
    return value.toUpperCase();
  }
}

function names(list, limit) {
  const seen = new Set();
  const out = [];
  (list || []).forEach((person) => {
    const name = String(person?.name || "").trim();
    if (!name || seen.has(name)) return;
    seen.add(name);
    out.push(name);
  });
  return limit ? out.slice(0, limit) : out;
}

export default function useTitleExtras(typeSlug, mediaId) {
  const query = useQuery({
    queryKey: ["dc-title-extras-v1", typeSlug, mediaId],
    queryFn: async ({ signal }) => {
      const url =
        API_ENDPOINT_URL + "/" + typeSlug + "/" + mediaId +
        "?api_key=" + TMDB_V3_API_KEY +
        "&language=it-IT&append_to_response=credits,videos&include_video_language=it,en,null";
      const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("tmdb " + response.status);
      return response.json();
    },
    enabled: !!mediaId,
    staleTime: 6 * 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  return useMemo(() => {
    const raw = query.data || {};
    const crew = raw?.credits?.crew || [];
    const cast = names(raw?.credits?.cast, 5);
    const directors = typeSlug === "tv"
      ? names(raw?.created_by, 3)
      : names(crew.filter((person) => person?.job === "Director"), 3);
    const novel = names(crew.filter((person) => person?.job === "Novel" || person?.job === "Book"), 2);

    const original = String(raw?.original_language || "").toLowerCase();
    const audio = ["Italiano"];
    if (original && original !== "it") {
      const name = languageName(original);
      if (name) audio.push(name);
    }

    const seen = new Set();
    const videos = (raw?.videos?.results || [])
      .filter((video) => video?.site === "YouTube" && video?.key && TYPE_RANK[video?.type] != null)
      .sort((a, b) => {
        const lang = (a.iso_639_1 === "it" ? 0 : 1) - (b.iso_639_1 === "it" ? 0 : 1);
        if (lang) return lang;
        const rank = TYPE_RANK[a.type] - TYPE_RANK[b.type];
        if (rank) return rank;
        const official = (a.official ? 0 : 1) - (b.official ? 0 : 1);
        if (official) return official;
        return String(b.published_at || "").localeCompare(String(a.published_at || ""));
      })
      .filter((video) => {
        if (seen.has(video.key)) return false;
        seen.add(video.key);
        return true;
      })
      .slice(0, 8)
      .map((video) => ({
        id: "yt:" + video.key,
        kind: "youtube",
        key: video.key,
        title: String(video.name || TYPE_LABEL[video.type] || "Video").trim(),
        kindLabel: TYPE_LABEL[video.type] || "Video",
        lang: video.iso_639_1 === "it" ? "Italiano" : languageName(video.iso_639_1) || "Originale",
        thumb: youTubeThumb(video.key).src,
        thumbFallback: youTubeThumb(video.key).fallback,
      }));

    const vote = Number(raw?.vote_average || 0);
    const votes = Number(raw?.vote_count || 0);

    return {
      loaded: !!query.data,
      cast,
      directors,
      novel,
      audio,
      subtitles: ["Italiano"],
      rating: vote > 0 && votes >= 5 ? vote.toFixed(1).replace(".", ",") : "",
      videos,
    };
  }, [query.data, typeSlug]);
}
