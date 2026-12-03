"""Offerte delle piattaforme italiane per il popup «Dove guardarlo».

Legge da JustWatch, per un titolo TMDB, ogni offerta in Italia: piattaforma,
tipo (abbonamento, noleggio, acquisto, gratis), qualità (SD/HD/4K), prezzo e
link diretto alla pagina del titolo sulla piattaforma.

Attenzione: usa il servizio interno (non pubblico) di JustWatch. Può cambiare o
essere bloccato in qualsiasi momento: in quel caso il frontend ripiega sui dati
TMDB (solo elenco delle piattaforme).
"""
import re
import time
import unicodedata
from typing import Optional

import httpx
from fastapi import APIRouter, Query

router = APIRouter()

_URL = "https://apis.justwatch.com/graphql"
_CACHE: dict = {}
_CONFIRM_CACHE: dict = {}
_CACHE_SECONDS = 3 * 60 * 60
_HEADERS = {
    "Content-Type": "application/json",
    "Accept": "application/json",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
}

_QUERY = """
query FlixitSearch($country: Country!, $language: Language!, $first: Int!, $filter: TitleFilter) {
  popularTitles(country: $country, first: $first, filter: $filter) {
    edges {
      node {
        objectType
        content(country: $country, language: $language) {
          title
          originalReleaseYear
          externalIds { tmdbId }
        }
        offers(country: $country, platform: WEB) {
          monetizationType
          presentationType
          retailPriceValue
          currency
          standardWebURL
          package {
            packageId
            clearName
            icon(profile: S100, format: PNG)
          }
        }
      }
    }
  }
}
"""

_GROUP = {
    "FLATRATE": "flatrate",
    "FLATRATE_AND_BUY": "flatrate",
    "FREE": "free",
    "ADS": "ads",
    "RENT": "rent",
    "BUY": "buy",
}
_QUALITY = {"SD": "SD", "HD": "HD", "_4K": "4K", "4K": "4K"}
_QUALITY_ORDER = {"SD": 0, "HD": 1, "4K": 2}


def _norm(text) -> str:
    text = unicodedata.normalize("NFKD", str(text or ""))
    text = "".join(ch for ch in text if not unicodedata.combining(ch)).casefold()
    return re.sub(r"[^a-z0-9]+", "", text)


async def _search(client: httpx.AsyncClient, term: str, object_type: str) -> list:
    body = {
        "operationName": "FlixitSearch",
        "query": _QUERY,
        "variables": {
            "country": "IT",
            "language": "it",
            "first": 8,
            "filter": {"searchQuery": term, "objectTypes": [object_type]},
        },
    }
    response = await client.post(_URL, json=body, headers=_HEADERS)
    response.raise_for_status()
    payload = response.json() or {}
    if payload.get("errors"):
        raise RuntimeError(str(payload["errors"])[:300])
    return [edge.get("node") or {} for edge in ((payload.get("data") or {}).get("popularTitles") or {}).get("edges") or []]


def _pick(nodes: list, tmdb_id: int, titles: list, year: Optional[int]):
    for node in nodes:
        ids = ((node.get("content") or {}).get("externalIds") or {})
        if str(ids.get("tmdbId") or "") == str(tmdb_id):
            return node
    # Senza id TMDB: stesso titolo e stesso anno.
    wanted = {_norm(t) for t in titles if t}
    for node in nodes:
        content = node.get("content") or {}
        if _norm(content.get("title")) in wanted and (not year or content.get("originalReleaseYear") == year):
            return node
    return None


def _icon(path: str) -> str:
    if not path:
        return ""
    path = path.replace("{profile}", "s100").replace("{format}", "png")
    return path if path.startswith("http") else "https://images.justwatch.com" + path


def _build(node: dict) -> dict:
    groups: dict = {}
    for offer in node.get("offers") or []:
        group = _GROUP.get(offer.get("monetizationType") or "")
        package = offer.get("package") or {}
        pid = package.get("packageId")
        if not group or not pid:
            continue
        quality = _QUALITY.get(offer.get("presentationType") or "", "")
        price = offer.get("retailPriceValue")
        price = float(price) if isinstance(price, (int, float)) and price > 0 else None
        providers = groups.setdefault(group, {})
        entry = providers.setdefault(pid, {
            "id": pid,
            "name": package.get("clearName") or "",
            "logo": _icon(package.get("icon") or ""),
            "url": "",
            "options": {},
        })
        if quality:
            current = entry["options"].get(quality)
            if current is None or (price is not None and (current["price"] is None or price < current["price"])):
                entry["options"][quality] = {"quality": quality, "price": price, "currency": offer.get("currency") or "EUR", "url": offer.get("standardWebURL") or ""}
        if not entry["url"] or _QUALITY_ORDER.get(quality, -1) >= max((_QUALITY_ORDER[q] for q in entry["options"]), default=-1):
            entry["url"] = offer.get("standardWebURL") or entry["url"]

    out = {}
    for group, providers in groups.items():
        rows = []
        for entry in providers.values():
            entry["options"] = sorted(entry["options"].values(), key=lambda o: _QUALITY_ORDER.get(o["quality"], 9))
            rows.append(entry)
        # Prima chi costa meno (noleggio e acquisto), poi in ordine alfabetico.
        rows.sort(key=lambda e: (min((o["price"] for o in e["options"] if o["price"]), default=999), e["name"].casefold()))
        out[group] = rows
    return out


# Abbonamenti che trasmettono in 4K. JustWatch per gli abbonamenti segnala quasi sempre solo
# SD/HD anche quando il titolo è in 4K (lo indica solo per noleggio e acquisto): il 4K si
# aggiunge quando il titolo esiste in 4K (offerte di noleggio/acquisto in 4K) oppure è una
# produzione originale della piattaforma, che le pubblica in 4K.
_UHD_PLATFORMS = {
    "netflix": "netflix",
    "amazonprimevideo": "prime",
    "disneyplus": "disney",
    "appletv": "apple",
    "appletvplus": "apple",
    "hbomax": "hbo",
    "max": "hbo",
    "paramountplus": "paramount",
}
_ORIGINAL_NETWORKS = {213: "netflix", 1024: "prime", 2739: "disney", 2552: "apple", 49: "hbo", 3186: "hbo", 4330: "paramount"}
_ORIGINAL_COMPANIES = [
    ("netflix", "netflix"), ("amazonmgm", "prime"), ("amazonstudios", "prime"), ("appleoriginal", "apple"),
    ("applestudios", "apple"), ("marvelstudios", "disney"), ("lucasfilm", "disney"), ("pixar", "disney"),
    ("waltdisneypictures", "disney"), ("waltdisneyanimation", "disney"), ("hbo", "hbo"), ("warnerbros", "hbo"),
    ("paramount", "paramount"),
]


async def _originals(media_type: str, tmdb_id: int) -> set:
    try:
        import server_core as core
        data = await core.fetch_tmdb_data(f"/{'tv' if media_type == 'tv' else 'movie'}/{tmdb_id}", {}) or {}
    except Exception:
        return set()
    owners = {_ORIGINAL_NETWORKS[n.get("id")] for n in data.get("networks") or [] if n.get("id") in _ORIGINAL_NETWORKS}
    companies = [_norm(c.get("name")) for c in data.get("production_companies") or []]
    for key, owner in _ORIGINAL_COMPANIES:
        if any(key in name for name in companies):
            owners.add(owner)
    return owners


async def _add_uhd(groups: dict, media_type: str, tmdb_id: int) -> None:
    rows = groups.get("flatrate") or []
    candidates = [r for r in rows if _UHD_PLATFORMS.get(_norm(r.get("name"))) and
                  not any(o.get("quality") == "4K" for o in r.get("options") or [])]
    if not candidates:
        return
    exists_in_4k = any(o.get("quality") == "4K" for group in groups.values() for r in group for o in r.get("options") or [])
    owners = set() if exists_in_4k else await _originals(media_type, tmdb_id)
    for row in candidates:
        platform = _UHD_PLATFORMS[_norm(row.get("name"))]
        if exists_in_4k or platform in owners or platform == "apple":
            row.setdefault("options", []).append({
                "quality": "4K", "price": None, "currency": "EUR", "url": row.get("url") or "", "plan": True,
            })


@router.get("/api/public/where-to-watch/{media_type}/{tmdb_id}")
async def where_to_watch(
    media_type: str,
    tmdb_id: int,
    title: str = Query("", max_length=200),
    original_title: str = Query("", max_length=200),
    year: Optional[int] = Query(None, ge=1880, le=2100),
):
    object_type = "SHOW" if media_type == "tv" else "MOVIE"
    key = (object_type, tmdb_id)
    hit = _CACHE.get(key)
    if hit and time.time() - hit[0] < _CACHE_SECONDS:
        return hit[1]

    titles = [t for t in dict.fromkeys([title, original_title]) if t]
    node = None
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            for term in titles:
                node = _pick(await _search(client, term, object_type), tmdb_id, titles, year)
                if node:
                    break
    except Exception as exc:  # servizio cambiato o bloccato: il frontend usa TMDB
        return {"found": False, "error": type(exc).__name__ + ": " + str(exc)[:200]}

    groups = _build(node) if node else {}
    if groups:
        try:
            await _add_uhd(groups, media_type, tmdb_id)
        except Exception:
            pass
    payload = {"found": bool(node), "groups": groups}
    _CACHE[key] = (time.time(), payload)
    return payload


async def offers_for(media_type: str, tmdb_id: int, titles: list, year: Optional[int] = None, fresh: bool = False):
    """Offerte JustWatch di un titolo (None se JustWatch non risponde). Usato anche da «In arrivo!»."""
    object_type = "SHOW" if media_type == "tv" else "MOVIE"
    key = (object_type, tmdb_id)
    hit = _CONFIRM_CACHE.get(key)
    if hit and not fresh and time.time() - hit[0] < 10 * 60:
        return hit[1]
    titles = [t for t in dict.fromkeys(titles) if t]
    node = None
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            for term in titles:
                node = _pick(await _search(client, term, object_type), tmdb_id, titles, year)
                if node:
                    break
    except Exception:
        return None
    groups = _build(node) if node else {}
    _CONFIRM_CACHE[key] = (time.time(), groups)
    return groups


_POPULAR_QUERY = """
query FlixitPopular($country: Country!, $language: Language!, $first: Int!, $filter: TitleFilter) {
  popularTitles(country: $country, first: $first, filter: $filter) {
    edges {
      node {
        objectType
        content(country: $country, language: $language) {
          title
          externalIds { tmdbId }
        }
      }
    }
  }
}
"""


async def popular_in_italy(first: int = 40, filter_extra: Optional[dict] = None) -> list:
    """Titoli più popolari in Italia secondo JustWatch, in ordine: [(tipo, tmdb_id, titolo)]."""
    body = {
        "operationName": "FlixitPopular",
        "query": _POPULAR_QUERY,
        "variables": {"country": "IT", "language": "it", "first": first,
                      "filter": {"objectTypes": ["MOVIE", "SHOW"], **(filter_extra or {})}},
    }
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.post(_URL, json=body, headers=_HEADERS)
    response.raise_for_status()
    payload = response.json() or {}
    if payload.get("errors"):
        raise RuntimeError(str(payload["errors"])[:300])
    out = []
    for edge in ((payload.get("data") or {}).get("popularTitles") or {}).get("edges") or []:
        node = edge.get("node") or {}
        content = node.get("content") or {}
        tmdb = (content.get("externalIds") or {}).get("tmdbId")
        if tmdb:
            out.append(("tv" if node.get("objectType") == "SHOW" else "movie", int(tmdb), content.get("title") or ""))
    return out


_UHD_QUERY = """
query FlixitUhd($country: Country!, $language: Language!, $first: Int!, $after: String, $filter: TitleFilter) {
  popularTitles(country: $country, first: $first, after: $after, filter: $filter) {
    pageInfo { endCursor hasNextPage }
    edges {
      node {
        objectType
        content(country: $country, language: $language) { externalIds { tmdbId } }
      }
    }
  }
}
"""


async def uhd_titles_in_italy(pages: int = 25, per_page: int = 100) -> list:
    """Titoli con almeno un'offerta 4K in Italia su una piattaforma ufficiale (JustWatch).
    Ritorna chiavi «movie:123» / «tv:456»."""
    keys, after = [], None
    async with httpx.AsyncClient(timeout=20.0) as client:
        for _ in range(pages):
            body = {
                "operationName": "FlixitUhd",
                "query": _UHD_QUERY,
                "variables": {"country": "IT", "language": "it", "first": per_page, "after": after,
                              "filter": {"objectTypes": ["MOVIE", "SHOW"], "presentationTypes": ["_4K"]}},
            }
            response = await client.post(_URL, json=body, headers=_HEADERS)
            response.raise_for_status()
            payload = response.json() or {}
            if payload.get("errors"):
                raise RuntimeError(str(payload["errors"])[:300])
            block = (payload.get("data") or {}).get("popularTitles") or {}
            for edge in block.get("edges") or []:
                node = edge.get("node") or {}
                tmdb = ((node.get("content") or {}).get("externalIds") or {}).get("tmdbId")
                if tmdb:
                    keys.append(("tv" if node.get("objectType") == "SHOW" else "movie") + ":" + str(int(tmdb)))
            info = block.get("pageInfo") or {}
            if not info.get("hasNextPage") or not info.get("endCursor"):
                break
            after = info["endCursor"]
    return list(dict.fromkeys(keys))


def register(app):
    app.include_router(router)
