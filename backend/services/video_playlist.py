"""
Playlist dei video di un titolo per il player della scheda.

- `items`: video riproducibili direttamente nel player del sito (HLS/MP4), con risoluzione letta dal
  manifest, lingua dell'audio, sottotitoli dichiarati e fonte. Fonti: anteprime pubbliche di Apple TV
  (tutte le lingue, trailer ed extra), IMDb e quanto il risolutore principale ha già trovato.
- `links`: video ufficiali (segnati `official` da TMDB) che esistono solo su YouTube o Vimeo. Si possono
  guardare nel sito con il lettore ufficiale della piattaforma solo se chi li ha pubblicati permette
  l'incorporamento (`embeddable`, verificato con l'oEmbed della piattaforma); altrimenti resta il
  collegamento alla fonte.

Il calcolo è lento (più fonti, un manifest per video): il risultato resta in cache 3 giorni nella
collezione `video_playlists`. Se una richiesta arriva senza cache, risponde con i soli link e
`pending: true` e completa il calcolo in background.
"""
from __future__ import annotations

import asyncio
import re
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import quote

import httpx
from fastapi import HTTPException

TTL = timedelta(days=3)
EMPTY_TTL = timedelta(hours=12)
LANG_NAMES = {"it": "Italiano", "en": "Inglese", "es": "Spagnolo", "fr": "Francese", "de": "Tedesco", "ja": "Giapponese",
              "ko": "Coreano", "pt": "Portoghese", "zh": "Cinese", "hi": "Hindi", "sv": "Svedese", "da": "Danese", "no": "Norvegese"}
SOURCE_NAMES = {"apple_itunes_it": "Apple TV", "apple_tv": "Apple TV", "imdb": "IMDb", "netflix": "Netflix", "prime_video": "Prime Video",
                "italian_web": "Web italiano", "theryston_apple_tv": "Apple TV", "theryston_netflix": "Netflix", "theryston_prime_video": "Prime Video"}
KIND_ORDER = {"Trailer": 0, "Teaser": 1, "Clip": 2, "Featurette": 3, "Dietro le quinte": 4, "Extra": 5}
TMDB_KIND = {"Trailer": "Trailer", "Teaser": "Teaser", "Clip": "Clip", "Featurette": "Featurette",
             "Behind the Scenes": "Dietro le quinte", "Bloopers": "Extra", "Opening Credits": "Extra"}


def lang_code(value: Optional[str]) -> str:
    return (str(value or "").split("-")[0].split("_")[0] or "").lower()[:3]


def lang_label(value: Optional[str]) -> str:
    code = lang_code(value)
    return LANG_NAMES.get(code, code.upper() if code else "Originale")


def video_kind(label: str) -> str:
    t = (label or "").lower()
    for word, kind in (("teaser", "Teaser"), ("trailer", "Trailer"), ("clip", "Clip"), ("featurette", "Featurette"),
                       ("dietro le quinte", "Dietro le quinte"), ("behind", "Dietro le quinte"), ("bonus", "Extra")):
        if word in t:
            return kind
    return "Trailer"


def same_video_key(url: str) -> str:
    m = re.search(r"[?&]id=(\d+)", url or "")
    return ("apple:" + m.group(1)) if m and "itunes.apple.com" in (url or "") else (url or "")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    return None


def official_links(videos: list[dict]) -> list[dict]:
    rows = []
    for v in videos or []:
        site, key = v.get("site"), v.get("key")
        # Solo video segnati come ufficiali da TMDB: i caricamenti di terzi (fan, canali di trailer) restano fuori.
        if not key or site not in ("YouTube", "Vimeo") or v.get("type") not in TMDB_KIND or not v.get("official"):
            continue
        url = f"https://www.youtube.com/watch?v={key}" if site == "YouTube" else f"https://vimeo.com/{key}"
        rows.append({
            "id": f"{site.lower()}:{key}", "site": site, "url": url, "title": str(v.get("name") or TMDB_KIND[v["type"]]).strip(),
            "kind": TMDB_KIND[v["type"]], "language": lang_code(v.get("iso_639_1")), "languageLabel": lang_label(v.get("iso_639_1")),
            "official": bool(v.get("official")), "published": (v.get("published_at") or "")[:10],
            "thumb": f"https://i.ytimg.com/vi/{key}/hqdefault.jpg" if site == "YouTube" else None,
        })
    rows.sort(key=lambda r: (r["language"] != "it", not r["official"], KIND_ORDER.get(r["kind"], 9), -int(r["published"].replace("-", "") or 0)))
    seen, out = set(), []
    for r in rows:
        if r["id"] not in seen:
            seen.add(r["id"])
            out.append(r)
    return out[:16]


OEMBED = {
    "YouTube": "https://www.youtube.com/oembed?format=json&url={url}",
    "Vimeo": "https://vimeo.com/api/oembed.json?url={url}",
}


async def check_embeddable(links: list[dict], http: Optional[httpx.AsyncClient] = None) -> list[dict]:
    """Segna `embeddable` sui link. L'oEmbed risponde 401/403 quando l'autore ha disattivato
    l'incorporamento e 404 quando il video non esiste più: questi ultimi si tolgono."""
    async def one(client, link):
        template = OEMBED.get(link.get("site"))
        if not template:
            return link
        try:
            res = await client.get(template.format(url=quote(link["url"], safe="")))
        except Exception:
            return {**link, "embeddable": False}
        if res.status_code == 404:
            return None
        return {**link, "embeddable": res.status_code == 200}

    own = http is None
    client = http or httpx.AsyncClient(timeout=6.0, follow_redirects=True, headers={"User-Agent": "doveguardarlo.eu"})
    try:
        rows = await asyncio.gather(*(one(client, link) for link in links))
    finally:
        if own:
            await client.aclose()
    return [r for r in rows if r]


def to_item(c: dict) -> Optional[dict]:
    url = c.get("manifest_url") or c.get("trailer_url")
    if not url or "youtube" in url or "youtu.be" in url:
        return None
    label = str(c.get("trailer_type") or "Trailer")
    subs = sorted({lang_code(s.get("language") or s.get("lang")) for s in (c.get("subtitles") or []) if isinstance(s, dict)} - {""})
    return {
        "id": same_video_key(url) + "|" + lang_code(c.get("audio_language")),
        "url": url, "title": label,
        "kind": video_kind(label), "language": lang_code(c.get("audio_language")), "languageLabel": lang_label(c.get("audio_language")),
        "source": c.get("source"), "sourceLabel": SOURCE_NAMES.get(str(c.get("source") or ""), "Fonte ufficiale"),
        "width": c.get("width"), "height": c.get("height"), "hdr": bool(c.get("hdr") or c.get("dolby_vision")),
        "subtitles": subs, "duration": c.get("duration_seconds"),
        "hls": ".m3u8" in url or "/hls/" in url,
    }


def merge_items(rows: list[dict]) -> list[dict]:
    best: dict[str, dict] = {}
    for r in rows:
        if not r:
            continue
        prev = best.get(r["id"])
        if prev is None or int(r.get("width") or 0) > int(prev.get("width") or 0):
            best[r["id"]] = r
    items = list(best.values())
    items.sort(key=lambda r: (r["language"] != "it", KIND_ORDER.get(r["kind"], 9), -int(r.get("width") or 0)))
    return items[:20]


def register_video_playlist(app, core, resolver=None, providers=None):
    col = core.db["video_playlists"]
    try:
        col.create_index([("type", 1), ("tmdbId", 1)], unique=True)
    except Exception:
        pass
    running: dict[str, asyncio.Task] = {}

    if providers is None:
        from services.trailers.providers.apple_tv import AppleTVTrailerProvider
        from services.trailers.providers.imdb import IMDbTrailerProvider
        providers = [AppleTVTrailerProvider(all_languages=True, extras=True), IMDbTrailerProvider()]

    async def uhd_variant(item: dict) -> None:
        """Le anteprime Apple esistono a volte anche in 4K: si usa la variante solo se il manifest lo conferma."""
        url = item["url"]
        if "itunes.apple.com" not in url or "aec=HD" not in url:
            return
        from services.trailers.manifest import inspect_hls
        probe = url.replace("aec=HD", "aec=UHD")
        try:
            async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as http:
                found = await inspect_hls(http, probe, source=item["source"], confidence=1.0, trailer_type=item["title"], official=True, default_language=None)
        except Exception:
            return
        top = max(found or [], key=lambda c: int(c.width or 0), default=None)
        if top and int(top.width or 0) > int(item.get("width") or 0):
            item.update(url=probe, width=top.width, height=top.height, hdr=bool(top.hdr or top.dolby_vision))

    async def compute(media_type: str, tmdb_id: int) -> dict:
        details = await core.fetch_tmdb_data(f"/{media_type}/{tmdb_id}", {
            "append_to_response": "external_ids,videos", "include_video_language": "it,en,null",
        }) or {}
        if not details:
            raise HTTPException(status_code=404, detail="Titolo non trovato")
        date = details.get("first_air_date") if media_type == "tv" else details.get("release_date")
        m = re.search(r"(?:19|20)\d{2}", str(date or ""))
        identity = {
            "type": media_type, "tmdbId": tmdb_id,
            "title": details.get("name") if media_type == "tv" else details.get("title"),
            "original_title": details.get("original_name") if media_type == "tv" else details.get("original_title"),
            "year": int(m.group(0)) if m else None, "release_date": date, "runtime": details.get("runtime"),
            "external_ids": details.get("external_ids") or {}, "provider_pages": {},
        }
        rows: list[dict] = []
        found = await asyncio.gather(*(asyncio.wait_for(p.discover(identity), timeout=40) for p in providers), return_exceptions=True)
        for res in found:
            if isinstance(res, list):
                rows += [to_item(c.to_dict()) for c in res]
        if resolver is not None:  # quello che il risolutore principale ha già verificato (Netflix, Prime...)
            doc = resolver.results.find_one({"type": media_type, "tmdbId": tmdb_id}, {"_id": 0, "alternatives": 1}) or {}
            rows += [to_item(c) for c in doc.get("alternatives") or []]
        items = merge_items(rows)
        links = official_links(((details.get("videos") or {}).get("results")) or [])
        _, links = await asyncio.gather(
            asyncio.gather(*(uhd_variant(i) for i in items[:8])),
            check_embeddable(links),
        )
        now = _now()
        doc = {
            "type": media_type, "tmdbId": tmdb_id, "items": items,
            "links": links,
            "computedAt": now, "expiresAt": now + (TTL if items else EMPTY_TTL),
        }
        col.update_one({"type": media_type, "tmdbId": tmdb_id}, {"$set": doc}, upsert=True)
        return doc

    def public(doc: dict, pending: bool = False) -> dict:
        return {"items": doc.get("items") or [], "links": doc.get("links") or [], "pending": pending,
                "computedAt": (doc.get("computedAt").isoformat() if isinstance(doc.get("computedAt"), datetime) else None)}

    @app.get("/api/public/videos/{media_type}/{tmdb_id}")
    async def video_playlist(media_type: str, tmdb_id: int, wait: float = 12.0):
        if media_type not in ("movie", "tv") or tmdb_id <= 0:
            raise HTTPException(status_code=400, detail="Tipo non valido")
        cached = col.find_one({"type": media_type, "tmdbId": tmdb_id}, {"_id": 0})
        if cached and (_aware(cached.get("expiresAt")) or _now()) > _now():
            return public(cached)
        key = f"{media_type}:{tmdb_id}"
        task = running.get(key)
        if task is None or task.done():
            task = asyncio.create_task(compute(media_type, tmdb_id))
            running[key] = task
            task.add_done_callback(lambda _t, k=key: running.pop(k, None))
        try:
            return public(await asyncio.wait_for(asyncio.shield(task), timeout=max(0.0, min(wait, 25.0))))
        except asyncio.TimeoutError:
            if cached:
                return public(cached, pending=True)
            # Intanto i link ufficiali, che costano una sola chiamata a TMDB.
            details = await core.fetch_tmdb_data(f"/{media_type}/{tmdb_id}/videos", {"include_video_language": "it,en,null"}) or {}
            return {"items": [], "links": official_links(details.get("results") or []), "pending": True, "computedAt": None}
        except HTTPException:
            raise
        except Exception as exc:  # una fonte rotta non deve rompere la scheda
            core.logger.warning("playlist video %s: %s", key, exc)
            return {"items": (cached or {}).get("items") or [], "links": (cached or {}).get("links") or [], "pending": False, "computedAt": None, "error": "fonti_non_disponibili"}

    return compute
