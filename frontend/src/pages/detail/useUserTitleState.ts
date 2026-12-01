// @ts-nocheck
/** "La mia lista" e "Mi piace" salvati sul backend, con lo stesso id utente di MyListPage. */
import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL } from "./detailUtils";

export function getUserId() {
  try {
    let id = localStorage.getItem("netflix_user_id");
    if (!id) {
      id = "user_" + Math.random().toString(36).slice(2, 11);
      localStorage.setItem("netflix_user_id", id);
    }
    return id;
  } catch {
    return "user_anon";
  }
}

async function getJson(url) {
  const response = await fetch(url, { cache: "no-store", headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(String(response.status));
  return response.json().catch(() => ({}));
}

export default function useUserTitleState(typeSlug, mediaId, detail, onError) {
  const [inList, setInList] = useState(false);
  const [liked, setLiked] = useState(false);
  const busy = useRef({ list: false, like: false });

  useEffect(() => {
    setInList(false);
    setLiked(false);
    if (!mediaId) return undefined;
    let alive = true;
    const uid = encodeURIComponent(getUserId());
    getJson(API_URL + "/api/user/list/check/" + uid + "/" + typeSlug + "/" + mediaId)
      .then((payload) => { if (alive) setInList(!!payload?.in_list); })
      .catch(() => undefined);
    getJson(API_URL + "/api/user/like/check/" + uid + "/" + typeSlug + "/" + mediaId)
      .then((payload) => { if (alive) setLiked(!!(payload?.liked ?? payload?.is_liked)); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [typeSlug, mediaId]);

  const toggleList = useCallback(async () => {
    if (!mediaId || busy.current.list) return;
    busy.current.list = true;
    const next = !inList;
    setInList(next);
    try {
      await postJson(API_URL + "/api/user/list/" + (next ? "add" : "remove"), {
        user_id: getUserId(),
        media_id: mediaId,
        media_type: typeSlug,
        title: detail?.title || detail?.name || "",
        poster_path: detail?.poster_path || null,
        backdrop_path: detail?.backdrop_path || null,
      });
    } catch {
      setInList(!next);
      onError?.("Non è stato possibile aggiornare la tua lista");
    } finally {
      busy.current.list = false;
    }
  }, [mediaId, typeSlug, inList, detail, onError]);

  const toggleLike = useCallback(async () => {
    if (!mediaId || busy.current.like) return;
    busy.current.like = true;
    const next = !liked;
    setLiked(next);
    try {
      const payload = await postJson(API_URL + "/api/user/like/toggle", {
        user_id: getUserId(),
        media_id: mediaId,
        media_type: typeSlug,
      });
      if (typeof payload?.liked === "boolean") setLiked(payload.liked);
    } catch {
      setLiked(!next);
      onError?.("Non è stato possibile salvare il tuo voto");
    } finally {
      busy.current.like = false;
    }
  }, [mediaId, typeSlug, liked, onError]);

  return { inList, liked, toggleList, toggleLike };
}
