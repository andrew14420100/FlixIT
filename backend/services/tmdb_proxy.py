"""Ponte verso TMDB per il sito: la chiave resta sul server e non arriva mai al browser.

GET /api/tmdb/<percorso>?<parametri> inoltra a https://api.themoviedb.org/3/<percorso> con la
chiave del server. Protezioni contro gli abusi:
  - solo i percorsi di sola lettura che il sito usa davvero (elenco chiuso);
  - parametri con nomi e lunghezze limitati, `api_key` del chiamante ignorata;
  - cache in memoria (15 minuti, anche le risposte 404) con richieste uguali accorpate;
  - limite per IP (240 richieste al minuto) e limite di richieste contemporanee verso TMDB;
  - risposte pubbliche e memorizzabili, così la cache di Cloudflare ne assorbe la gran parte.
Nella risposta non compaiono mai la chiave né l'URL di TMDB.
"""
import asyncio
import json
import os
import re
import time
from typing import Dict, Tuple

from services.bounded_cache import BoundedCache
from fastapi import HTTPException, Request
from fastapi.responses import Response

from services.security import client_ip
from services.site_stats import RateLimit

_PATHS = re.compile(
    r"^(?:"
    r"search/(?:multi|movie|tv|person|keyword|company|collection)"
    r"|(?:movie|tv)/\d{1,9}(?:/(?:images|videos|credits|aggregate_credits|recommendations|similar|release_dates"
    r"|content_ratings|watch/providers|keywords|external_ids|translations|alternative_titles))?"
    r"|tv/\d{1,9}/season/\d{1,4}(?:/episode/\d{1,5})?"
    r"|discover/(?:movie|tv)"
    r"|trending/(?:all|movie|tv|person)/(?:day|week)"
    r"|(?:movie|tv)/(?:popular|top_rated|now_playing|upcoming|on_the_air|airing_today)"
    r"|genre/(?:movie|tv)/list"
    r"|configuration(?:/languages|/countries)?"
    r"|person/\d{1,9}(?:/(?:combined_credits|images))?"
    r"|collection/\d{1,9}"
    r"|watch/providers/(?:movie|tv|regions)"
    r")$"
)
_PARAM_NAME = re.compile(r"^[a-z_]{1,40}(?:\.(?:gte|lte))?$")
_MAX_PARAMS = 20
_MAX_VALUE = 300

CACHE_SECONDS = 15 * 60
CACHE_MAX = 3000
# Corpi delle risposte in byte, con un tetto complessivo: prima erano 4000 voci di qualsiasi dimensione.
# La gran parte delle richieste la serve comunque la cache di Cloudflare (Cache-Control pubblico).
_cache = BoundedCache("proxy-tmdb", int(os.environ.get("TMDB_PROXY_CACHE_MAX_MB", "24")) * 1024 * 1024, CACHE_MAX,
                      ttl=6 * 3600)
_inflight: Dict[Tuple, asyncio.Future] = {}
_limit = RateLimit(limit=240, window=60.0)


def _clean_params(request: Request) -> Tuple[Tuple[str, str], ...]:
    items = []
    for name, value in request.query_params.multi_items():
        if name.lower() in ("api_key", "apikey", "access_token"):
            continue  # la chiave la mette solo il server
        if not _PARAM_NAME.match(name) or len(value) > _MAX_VALUE:
            raise HTTPException(status_code=400, detail="Parametro non valido")
        items.append((name, value))
    if len(items) > _MAX_PARAMS:
        raise HTTPException(status_code=400, detail="Troppi parametri")
    return tuple(sorted(items))


def register_tmdb_proxy(app, core) -> None:
    @app.get("/api/tmdb/{path:path}")
    async def tmdb_proxy(path: str, request: Request):
        path = path.strip("/")
        if not _PATHS.match(path):
            raise HTTPException(status_code=404, detail="Percorso non disponibile")
        params = _clean_params(request)
        if not core.TMDB_API_KEY:
            raise HTTPException(status_code=503, detail="Catalogo temporaneamente non disponibile")
        key = (path, params)
        now = time.monotonic()
        stored = _cache.get_entry(key)
        hit = (stored[0], *stored[1]) if stored else None
        if not hit or now - hit[0] > CACHE_SECONDS:
            # Solo le richieste che arrivano davvero a TMDB contano nel limite per IP.
            if not _limit.allow(client_ip(request)):
                if hit:
                    return _reply(hit[1], hit[2], stale=True)
                raise HTTPException(status_code=429, detail="Troppe richieste, riprova tra poco")
            hit = await _load(core, key, path, params, hit)
        return _reply(hit[1], hit[2])


async def _load(core, key, path, params, old):
    pending = _inflight.get(key)
    if pending is not None:
        return await pending
    future = asyncio.get_running_loop().create_future()
    _inflight[key] = future
    try:
        headers, query = {}, dict(params)
        if core.TMDB_API_KEY.startswith("eyJ"):
            headers["Authorization"] = f"Bearer {core.TMDB_API_KEY}"
        else:
            query["api_key"] = core.TMDB_API_KEY
        try:
            res = await core._tmdb_get("/" + path, query, headers)
            status = res.status_code
            body = res.content if status == 200 else json.dumps({"status_code": status}).encode()
        except Exception:
            if old:  # TMDB irraggiungibile: meglio una copia meno recente che un errore
                future.set_result(old)
                return old
            raise HTTPException(status_code=502, detail="Catalogo non raggiungibile")
        if status in (200, 404):
            entry = (time.monotonic(), status, body)
            _cache.set(key, (status, body), len(body) + 400)
        else:
            entry = old or (time.monotonic(), 502, json.dumps({"status_code": status}).encode())
        future.set_result(entry)
        return entry
    except BaseException as exc:
        if not future.done():
            future.set_exception(exc)
            future.exception()  # evita l'avviso «exception never retrieved»
        raise
    finally:
        _inflight.pop(key, None)


def _reply(status: int, body: bytes, stale: bool = False) -> Response:
    cache = "public, max-age=600, stale-while-revalidate=3600" if status in (200, 404) else "no-store"
    headers = {"Cache-Control": cache}
    if stale:
        headers["X-Dg-Tmdb"] = "stale"
    return Response(content=body, status_code=status, media_type="application/json", headers=headers)
