"""Sorgenti video BitTorrent (WebTorrent) per il player di Dove Guardarlo.

Modulo separato e disattivabile:
  - impostazione `webtorrent_enabled` (pannello admin > Impostazioni), oppure
  - variabile d'ambiente FLIXIT_WEBTORRENT=off, che lo spegne sempre.

Le sorgenti arrivano da "fornitori" registrati in PROVIDERS. Ognuno risponde solo per i
titoli che conosce, con un indice per id TMDB: il costo di una ricerca non cresce con la
dimensione del catalogo. Per aggiungere una nuova sorgente autorizzata basta scrivere un
nuovo fornitore (o inserire righe nella collezione MongoDB `torrent_sources`) senza
toccare il player.

Il campo `license` riporta la licenza del catalogo o lo stato della sorgente manuale.
"""
import hmac
import json
import logging
import os
import re
import time
from pathlib import Path
from typing import Literal, Optional
from urllib.parse import quote, urlparse

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field, field_validator, model_validator

logger = logging.getLogger("torrent_sources")
SETTING_KEY = "webtorrent_enabled"
MAGNET_RE = re.compile(r"^magnet:\?(?:[^&]+&)*?xt=urn:btih:([0-9a-fA-F]{40}|[A-Za-z2-7]{32})(&|$)")
CATALOG_FILE = Path(__file__).with_name("torrent_catalog.json")


class TorrentSource(BaseModel):
    media_type: str = Field(pattern="^(movie|tv)$")
    tmdb_id: int = Field(gt=0)
    season: Optional[int] = None
    episode: Optional[int] = None
    title: str = Field(min_length=1, max_length=200)
    magnet: str = Field(default="", max_length=4000)
    hls_url: str = Field(default="", max_length=4000)
    file_hint: str = Field(default="", max_length=200)  # parte del nome del file video nel torrent
    license: str = Field(min_length=2, max_length=120)
    origin: str = Field(min_length=2, max_length=300)  # chi distribuisce il file (fonte verificata)
    quality: str = Field(default="", max_length=20)
    torrent_url: str = Field(default="", max_length=500)  # file .torrent ufficiale (metadati senza peer)
    webseeds: list = Field(default_factory=list)  # server HTTPS che distribuiscono gli stessi file (BEP19)
    enabled: bool = True

    @field_validator("torrent_url")
    @classmethod
    def _torrent_url(cls, value: str) -> str:
        if value and urlparse(value).scheme != "https":
            raise ValueError("torrent_url deve essere https")
        return value

    @field_validator("webseeds")
    @classmethod
    def _webseeds(cls, value: list) -> list:
        out = []
        for url in value or []:
            if urlparse(str(url)).scheme != "https":
                raise ValueError("I web seed devono essere https")
            out.append(str(url) if str(url).endswith("/") else str(url) + "/")
        return out[:3]

    @property
    def info_hash(self) -> str:
        return MAGNET_RE.match(self.magnet).group(1).lower() if self.magnet else ""

    @field_validator("magnet")
    @classmethod
    def _magnet(cls, value: str) -> str:
        if value.strip() and not MAGNET_RE.match(value.strip()):
            raise ValueError("Magnet link non valido")
        return value.strip()

    @field_validator("hls_url")
    @classmethod
    def _hls_url(cls, value: str) -> str:
        value = value.strip()
        if value:
            url = urlparse(value)
            if (url.scheme != "https" or not url.hostname or url.username is not None
                    or not url.path.lower().endswith(".m3u8")
                    or any(char.isspace() or char == chr(92) for char in value)):
                raise ValueError("Inserisci un URL HTTPS di una playlist .m3u8")
        return value

    @model_validator(mode="after")
    def _source_type(self):
        if bool(self.magnet) == bool(self.hls_url):
            raise ValueError("Indica una sola sorgente video")
        return self

    def public(self) -> dict:
        relay = bool(self.torrent_url or self.webseeds)
        return {
            "title": self.title,
            "info_hash": self.info_hash,
            "magnet": self.magnet,
            **({"hls_url": self.hls_url} if self.hls_url else {}),
            "torrent_url": self.torrent_url,
            # Ponte del nostro server, usato solo se il browser non raggiunge le fonti dirette.
            "relay_torrent_url": f"/api/public/torrent/relay/{self.info_hash}.torrent" if self.torrent_url else "",
            "relay_webseed": f"/api/public/torrent/relay/{self.info_hash}/seed/" if self.webseeds else "",
            "has_relay": relay,
            "file_hint": self.file_hint,
            "license": self.license,
            "origin": self.origin,
            "quality": self.quality,
        }


class StaticCatalogProvider:
    """Contenuti a licenza aperta verificati, dichiarati in torrent_catalog.json."""

    name = "catalogo-aperto"

    def __init__(self, path: Path):
        self._index: dict = {}
        try:
            rows = json.loads(path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            rows = []
        for row in rows:
            source = TorrentSource(**row)
            if source.enabled:
                self._index.setdefault(_key(source.media_type, source.tmdb_id, source.season, source.episode), []).append(source)

    def lookup(self, media_type, tmdb_id, season=None, episode=None) -> list:
        return list(self._index.get(_key(media_type, tmdb_id, season, episode), []))


class MongoProvider:
    """Sorgenti autorizzate aggiunte dall'amministratore (collezione `torrent_sources`)."""

    name = "admin"

    def __init__(self, db):
        self._col = db["torrent_sources"]
        try:
            self._col.create_index([("media_type", 1), ("tmdb_id", 1), ("season", 1), ("episode", 1)])
        except Exception:
            pass

    def lookup(self, media_type, tmdb_id, season=None, episode=None) -> list:
        query = {"media_type": media_type, "tmdb_id": tmdb_id, "enabled": True}
        if media_type == "tv":
            query.update({"season": season, "episode": episode})
        out = []
        for row in self._col.find(query, {"_id": 0}).limit(10):
            try:
                out.append(TorrentSource(**row))
            except Exception:
                continue
        return out

    def source_by_hash(self, info_hash: str):
        """Per il ponte di riserva: anche le sorgenti inserite dall'admin possono usarlo."""
        try:
            row = self._col.find_one({"info_hash": info_hash.lower(), "enabled": True}, {"_id": 0})
            return TorrentSource(**row) if row else None
        except Exception:
            return None


def _key(media_type, tmdb_id, season=None, episode=None):
    if media_type == "tv":
        return (media_type, int(tmdb_id), int(season or 0), int(episode or 0))
    return (media_type, int(tmdb_id), 0, 0)


PROVIDERS: list = []
_get_setting = None
_set_setting = None


def _env_off() -> bool:
    return os.environ.get("FLIXIT_WEBTORRENT", "").strip().lower() in {"0", "off", "false", "no"}


def is_enabled() -> bool:
    if _env_off():
        return False
    try:
        return bool(_get_setting(SETTING_KEY, True)) if _get_setting else True
    except Exception:
        return True


async def find_sources(media_type, tmdb_id, season=None, episode=None, *, include_torrents=True) -> list:
    seen, out = set(), []
    for provider in PROVIDERS:
        try:
            if not include_torrents and not isinstance(provider, MongoProvider):
                continue
            if hasattr(provider, "lookup_async"):
                found = await provider.lookup_async(media_type, tmdb_id, season, episode)
            else:
                found = provider.lookup(media_type, tmdb_id, season, episode)
            for source in found:
                key = source.hls_url or source.magnet
                if key in seen or (not include_torrents and not source.hls_url):
                    continue
                seen.add(key)
                out.append(dict(source.public(), provider=provider.name))
        except Exception:
            continue  # un fornitore guasto non blocca gli altri
    return out


router = APIRouter()

# --- Ponte HTTP per i soli contenuti del catalogo autorizzato (niente proxy aperto, niente salvataggi) ---
_http: Optional[httpx.AsyncClient] = None
_torrent_cache: dict = {}
_TORRENT_CACHE_SECONDS = 6 * 60 * 60
_PASS_HEADERS = ("content-type", "content-length", "content-range", "accept-ranges", "last-modified", "etag")


def _client() -> httpx.AsyncClient:
    global _http
    if _http is None:
        _http = httpx.AsyncClient(timeout=httpx.Timeout(20.0, read=60.0), follow_redirects=True, limits=httpx.Limits(max_connections=50))
    return _http


def _source_by_hash(info_hash: str):
    info_hash = info_hash.lower()
    for provider in PROVIDERS:
        if hasattr(provider, "source_by_hash"):
            source = provider.source_by_hash(info_hash)
            if source:
                return source
            continue
        index = getattr(provider, "_index", None)
        if index is None:
            continue
        for rows in index.values():
            for source in rows:
                if source.info_hash == info_hash:
                    return source
    return None


async def request_hls_preparation(info_hash: str):
    origin = os.environ.get("FLIXIT_TORRENT_HLS_ORIGIN", "").rstrip("/")
    secret = os.environ.get("FLIXIT_TORRENT_HLS_TOKEN", "")
    if not secret or not re.fullmatch(r"[a-f0-9]{40}", info_hash):
        return
    url = urlparse(origin)
    if url.scheme != "https" or not url.hostname or url.path or url.query or url.fragment or url.username:
        return
    try:
        response = await _client().post(
            f"{origin}/hls/{info_hash}/video.m3u8",
            headers={"Authorization": f"Bearer {secret}"},
            follow_redirects=False,
            timeout=10,
        )
        if response.status_code not in (202, 204):
            logger.warning("Preparazione HLS non accettata: HTTP %s", response.status_code)
    except httpx.HTTPError as error:
        logger.warning("Servizio di preparazione HLS non raggiungibile: %s", type(error).__name__)


class AdminSourceInput(BaseModel):
    """Sorgente aggiunta dal pannello admin tramite URL HLS o API compatibile con i magnet esistenti."""
    media_type: str = Field(pattern="^(movie|tv)$")
    tmdb_id: int = Field(gt=0)
    season: Optional[int] = None
    episode: Optional[int] = None
    title: str = Field(min_length=1, max_length=200)
    magnet: str = Field(default="", max_length=4000)
    hls_url: str = Field(default="", max_length=4000)
    trailer_duration: Literal[60, 90, 120] = 90
    bunny_import_id: Optional[str] = Field(default=None, pattern=r"^[a-f0-9]{24}$")
    file_hint: str = Field(default="", max_length=200)
    origin: str = Field(default="", max_length=300)
    quality: str = Field(default="", max_length=20)
    torrent_url: str = Field(default="", max_length=500)
    webseeds: list = Field(default_factory=list)
    enabled: bool = True


def _known_open_sources() -> dict:
    """Infohash -> sorgente del catalogo a licenza aperta già verificato nel codice."""
    out = {}
    for provider in PROVIDERS:
        for rows in (getattr(provider, "_index", None) or {}).values():
            for source in rows:
                out[source.info_hash] = source
    return out


class SettingsUpdate(BaseModel):
    enabled: bool


class SourceToggle(BaseModel):
    enabled: bool


class TrailerDuration(BaseModel):
    duration: Literal[60, 90, 120] = 90


def _admin_row(row: dict) -> dict:
    out = {k: v for k, v in row.items() if k != "_id"}
    out["id"] = str(row["_id"])
    if "generated_trailer" in out:
        out["generated_trailer"] = {key: value for key, value in out["generated_trailer"].items()
                                    if key in {"state", "duration", "error"}}
    for key in ("created_at", "updated_at"):
        if hasattr(out.get(key), "isoformat"):
            out[key] = out[key].isoformat()
    return out


def hls_catalog(db, now=None, early_since=None):
    """Solo riferimenti pubblici. Nessun URL o token nelle risposte del catalogo.

    ``early_until``/``early_episodes`` dicono fin quando un titolo/episodio è
    in accesso anticipato (prime 24 ore, solo Unlimited/admin): la scheda
    resta visibile a tutti, riproduzione e download sono bloccati lato
    server per gli altri piani. Senza ``early_since`` (attivazione) nessun
    titolo viene segnalato: i vecchi contenuti non si bloccano a posteriori.
    """
    from services import entitlements as _ent
    titles = {}
    fields = dict.fromkeys(("tmdb_id", "media_type", "season", "episode", "title", "quality", "hls_url",
                            "created_at", "updated_at"), 1)
    query = {"enabled": True, "hls_url": {"$type": "string", "$ne": ""},
             "bunny_state": {"$nin": ["pending", "removed"]}}
    for row in db["torrent_sources"].find(query, fields).sort("_id", -1):
        kind, identifier = row.get("media_type"), row.get("tmdb_id")
        if kind not in ("tv", "movie") or not isinstance(identifier, int) or identifier <= 0:
            continue
        try:
            if not TorrentSource._hls_url(row["hls_url"]):
                continue
        except ValueError:
            continue
        season, number = row.get("season"), row.get("episode")
        if kind == "tv" and not all(isinstance(n, int) and n > 0 for n in (season, number)):
            continue
        item = titles.setdefault((kind, identifier), {
            "id": identifier, "tmdbId": identifier, "type": kind, "media_type": kind,
            "title": row.get("title") or "", "episodes": {}, "height": 0, "added_at": "",
            "early_until": None, "early_episodes": {},
            "_early_first": {},  # chiave episodio/film -> prima data di aggiunta
        })
        # Data di aggiunta del titolo: la più recente tra le sue sorgenti
        # (per le serie un nuovo episodio rimette la serie in cima).
        stamp = row.get("created_at") or row.get("updated_at")
        if hasattr(stamp, "isoformat"):
            stamp = stamp.isoformat()
        if isinstance(stamp, str) and stamp > item["added_at"]:
            item["added_at"] = stamp
        quality = str(row.get("quality") or "").lower().strip()
        if quality in ("4k", "4k uhd"):
            quality = "2160p"
        if re.fullmatch(r"[1-9]\d{2,3}p", quality):
            item["height"] = max(item["height"], int(quality[:-1]))
        # Accesso anticipato dalla prima aggiunta di quel film/episodio
        # (created_at, mai updated_at: ritocchi e riattivazioni di titoli
        # vecchi non devono ribloccarli).
        created = _ent.parse_dt(row.get("created_at"))
        if created:
            key = f"{season}:{number}" if kind == "tv" else "movie"
            previous = item["_early_first"].get(key)
            if previous is None or created < previous:
                item["_early_first"][key] = created
        if kind == "tv":
            item["episodes"].setdefault(str(season), set()).add(number)
            if season == number == 1 and row.get("title"):
                item["title"] = row["title"]
    result = []
    for item in titles.values():
        # Una serie compare se ha almeno un episodio disponibile, anche se
        # manca la S1E1 (es. caricamento partito dalla stagione 2).
        if item["type"] == "tv" and not any(item["episodes"].values()):
            continue
        item["episodes"] = {key: sorted(values) for key, values in item["episodes"].items()}
        for key, added in item.pop("_early_first").items():
            window = _ent.early_window(added, now=now, since=early_since)
            if window and window["active"]:
                if key != "movie":
                    item["early_episodes"][key] = window["available_at"]
                if not item["early_until"] or window["available_at"] > item["early_until"]:
                    item["early_until"] = window["available_at"]
        result.append(item)
    # Dal più recente al più vecchio; senza data in coda, ordine stabile.
    result.sort(key=lambda item: item["added_at"], reverse=True)
    return result


def register(app, db, get_current_admin, get_setting, set_setting, fetch_tmdb=None):
    global _get_setting, _set_setting
    _get_setting, _set_setting = get_setting, set_setting
    # Accesso anticipato: l'istante di attivazione si fissa al primo avvio
    # con questo codice, così i titoli già in catalogo non si bloccano.
    from services import entitlements as _ent_boot
    if _ent_boot.early_hours() > 0:
        _ent_boot.resolve_early_since(db, create=True)
    PROVIDERS.clear()
    PROVIDERS.append(StaticCatalogProvider(CATALOG_FILE))
    PROVIDERS.append(MongoProvider(db))
    archive = None
    if fetch_tmdb is not None:
        # Ricerca automatica su Internet Archive (API ufficiali), per i film non già nel registro.
        from torrent_archive import InternetArchiveProvider
        archive = InternetArchiveProvider(db, fetch_tmdb, TorrentSource)
        PROVIDERS.append(archive)

    @router.get("/api/internal/torrent-hls/{info_hash}")
    async def hls_worker_source(info_hash: str, request: Request):
        secret = os.environ.get("FLIXIT_TORRENT_HLS_TOKEN", "")
        supplied = request.headers.get("authorization", "")
        if not secret or not hmac.compare_digest(supplied.encode(), f"Bearer {secret}".encode()):
            raise HTTPException(status_code=404)
        if not is_enabled() or not re.fullmatch(r"[a-f0-9]{40}", info_hash):
            raise HTTPException(status_code=404)
        source = _source_by_hash(info_hash)
        if not source or not source.enabled:
            raise HTTPException(status_code=404)
        return {"magnet": source.magnet, "fileHint": source.file_hint, "quality": source.quality}

    def _source_rows(media_type, tmdb_id, season=None, episode=None):
        query = {"media_type": media_type, "tmdb_id": int(tmdb_id), "enabled": True,
                 "bunny_state": {"$nin": ["pending", "removed"]}}
        if media_type == "tv":
            query.update({"season": int(season or 0), "episode": int(episode or 0)})
        return list(db["torrent_sources"].find(query, {"_id": 0}).limit(20))

    def _early_state(request, media_type, tmdb_id, season=None, episode=None):
        """Accesso anticipato reale: senza Unlimited/admin niente sorgenti."""
        from services import entitlements as _ent
        rows = _source_rows(media_type, tmdb_id, season, episode)
        if not rows:
            return None, rows
        user = _ent.optional_user(db, request)
        state = _ent.early_state_for_rows(
            rows, user, db["premium_plans"],
            since=_ent.resolve_early_since(db))
        return state, rows

    @router.get("/api/public/torrent/catalog")
    def public_hls_catalog():
        from services import entitlements as _ent
        return {"items": hls_catalog(db, early_since=_ent.resolve_early_since(db))}

    @router.get("/api/public/torrent/qualities")
    def public_qualities():
        fields = {"_id": 0, "media_type": 1, "tmdb_id": 1, "quality": 1, "season": 1, "episode": 1}
        result = {}
        for row in db["torrent_sources"].find({"enabled": True, "hls_url": {"$type": "string", "$ne": ""}, "quality": {"$exists": True}}, fields):
            quality = str(row.get("quality") or "").strip().lower()
            if quality in ("4k", "4k uhd"):
                quality = "2160p"
            if not re.fullmatch(r"[1-9]\d{2,3}p", quality) or not row.get("tmdb_id"):
                continue
            key = f"{row.get('media_type')}:{row['tmdb_id']}"
            keys = [key]
            if row.get("media_type") == "tv":
                keys.append(f"{key}:{row.get('season')}:{row.get('episode')}")
            for target in keys:
                result[target] = max(result.get(target, 0), int(quality[:-1]))
        return result

    @router.get("/api/public/torrent/status")
    async def torrent_status():
        return {"enabled": is_enabled()}

    @router.get("/api/public/torrent/movie/{tmdb_id}")
    async def torrent_movie(tmdb_id: int, request: Request):
        early, _rows = _early_state(request, "movie", tmdb_id)
        if early and early["locked"]:
            return {"enabled": True, "sources": [], "early_access": early}
        torrent_enabled = is_enabled()
        sources = await find_sources("movie", tmdb_id, include_torrents=torrent_enabled)
        return {"enabled": torrent_enabled or bool(sources), "sources": sources,
                **({"early_access": early} if early else {})}

    @router.get("/api/public/torrent/tv/{tmdb_id}/{season}/{episode}")
    async def torrent_tv(tmdb_id: int, season: int, episode: int, request: Request):
        early, _rows = _early_state(request, "tv", tmdb_id, season, episode)
        if early and early["locked"]:
            return {"enabled": True, "sources": [], "early_access": early}
        torrent_enabled = is_enabled()
        sources = await find_sources("tv", tmdb_id, season, episode, include_torrents=torrent_enabled)
        return {"enabled": torrent_enabled or bool(sources), "sources": sources,
                **({"early_access": early} if early else {})}

    class DownloadIn(BaseModel):
        season: Optional[int] = None
        episode: Optional[int] = None

    @router.post("/api/premium/download/{media_type}/{tmdb_id}")
    async def premium_download(media_type: str, tmdb_id: int, data: DownloadIn,
                               request: Request):
        """Download MP4 Bunny secondo piano (Pro 1080p, Unlimited/admin 4K).

        Autorizzazione, tetto qualità e accesso anticipato sono verificati
        qui, mai solo in UI. La chiave API Bunny non lascia il server: si
        restituisce solo l'URL del file (firmato se la pull zone usa la
        token authentication), dopo aver verificato che esista davvero.
        """
        import asyncio as _asyncio
        from datetime import datetime as _dt, timezone as _tz
        from services import devices as _rules
        from services import entitlements as _ent

        if media_type not in ("movie", "tv"):
            raise HTTPException(status_code=404, detail="Titolo non trovato")
        user = _ent.optional_user(db, request)
        if not user:
            raise HTTPException(status_code=401, detail={
                "code": "login_required",
                "message": "Accedi per scaricare: il download è incluso in Pro e Unlimited.",
                "upsell_url": "/premium"})
        plans = db["premium_plans"]
        if not _rules.download_allowed(user, plans):
            raise HTTPException(status_code=403, detail={
                "code": "download_plan_required",
                "message": "Il download è incluso in Pro (fino a 1080p) e Unlimited (fino a 4K).",
                "required_plan": "pro", "upsell_url": "/premium"})
        season = data.season if media_type == "tv" else None
        episode = data.episode if media_type == "tv" else None
        if media_type == "tv" and (not season or not episode):
            raise HTTPException(status_code=422, detail="Indica stagione ed episodio")
        rows = [r for r in _source_rows(media_type, tmdb_id, season, episode)
                if _ent.bunny_video_ref(r.get("hls_url") or "")]
        if not rows:
            raise HTTPException(status_code=404, detail={
                "code": "download_unavailable",
                "message": "Download non disponibile per questo titolo."})
        early = _ent.early_state_for_rows(
            rows, user, plans, since=_ent.resolve_early_since(db))
        if early and early["locked"]:
            raise HTTPException(status_code=403, detail={
                "code": "early_access",
                "message": "Accesso anticipato Unlimited: per il tuo piano sarà "
                           "disponibile tra 24 ore dall'aggiunta.",
                "available_at": early["available_at"],
                "required_plan": "unlimited", "upsell_url": "/premium"})
        cap = _rules.download_cap(user, plans)  # None = admin esente
        candidates = _ent.download_candidates(rows[0]["hls_url"], cap)
        site_origin = os.environ.get(
            "FLIXIT_SITE_ORIGIN", "https://doveguardarlo.eu").rstrip("/")

        async def probe(candidate):
            url, expires = _ent.maybe_sign_bunny_url(candidate["url"])
            try:
                async with _client().stream(
                        "GET", url,
                        headers={"Range": "bytes=0-0",
                                 "Referer": site_origin + "/"},
                        timeout=10) as response:
                    return candidate, url, expires, response.status_code, \
                        str(response.headers.get("content-type") or "")
            except Exception:
                return candidate, url, expires, 0, ""

        results = await _asyncio.gather(*(probe(c) for c in candidates))
        for candidate, url, expires, status, content_type in results:
            if status in (200, 206):
                extension = "mp4"
                if candidate["kind"] == "original":
                    if "matroska" in content_type:
                        extension = "mkv"
                    elif "quicktime" in content_type:
                        extension = "mov"
                    elif "webm" in content_type:
                        extension = "webm"
                return {
                    "url": url,
                    "filename": _ent.download_filename(
                        rows[0].get("title"), season, episode,
                        candidate["label"], extension),
                    "quality_label": candidate["label"],
                    "height": candidate["height"],
                    "kind": candidate["kind"],
                    "expires_at": (_dt.fromtimestamp(expires, _tz.utc).isoformat()
                                   if expires else None),
                }
        logger.warning(
            "download Bunny non pronto tmdb=%s %s S%sE%s stati=%s",
            tmdb_id, media_type, season, episode,
            [(c["label"], st) for c, _u, _e, st, _ct in results])
        raise HTTPException(status_code=503, detail={
            "code": "download_not_ready",
            "message": "Il file da scaricare non è ancora pronto per questo "
                       "titolo. Riprova più tardi."})

    @router.get("/api/admin/torrent/settings")
    async def admin_torrent_settings(_admin=Depends(get_current_admin)):
        return {"enabled": is_enabled(), "forced_off_by_env": _env_off()}

    @router.put("/api/admin/torrent/settings")
    async def admin_update_torrent_settings(data: SettingsUpdate, _admin=Depends(get_current_admin)):
        if _env_off() and data.enabled:
            raise HTTPException(status_code=409, detail="Disattivato dal server (FLIXIT_WEBTORRENT=off)")
        set_setting(SETTING_KEY, bool(data.enabled))
        return {"enabled": is_enabled(), "forced_off_by_env": _env_off()}

    @router.get("/api/public/torrent/relay/{info_hash}.torrent")
    async def relay_torrent_file(info_hash: str):
        if not is_enabled():
            raise HTTPException(status_code=404)
        source = _source_by_hash(info_hash)
        if not source or not source.torrent_url:
            raise HTTPException(status_code=404)
        hit = _torrent_cache.get(source.info_hash)
        if not hit or time.time() - hit[0] > _TORRENT_CACHE_SECONDS:
            res = await _client().get(source.torrent_url)
            if res.status_code != 200 or len(res.content) > 5 * 1024 * 1024:
                raise HTTPException(status_code=502, detail="File .torrent non raggiungibile")
            hit = (time.time(), res.content)
            _torrent_cache[source.info_hash] = hit
        return Response(content=hit[1], media_type="application/x-bittorrent", headers={"Cache-Control": "public, max-age=3600"})

    @router.api_route("/api/public/torrent/relay/{info_hash}/seed/{path:path}", methods=["GET", "HEAD"])
    async def relay_webseed(info_hash: str, path: str, request: Request):
        if not is_enabled():
            raise HTTPException(status_code=404)
        source = _source_by_hash(info_hash)
        if not source or not source.webseeds or ".." in path:
            raise HTTPException(status_code=404)
        upstream = source.webseeds[0] + quote(path)
        headers = {}
        if request.headers.get("range"):
            headers["Range"] = request.headers["range"]
        client = _client()
        req = client.build_request(request.method, upstream, headers=headers)
        try:
            res = await client.send(req, stream=True)
        except httpx.HTTPError as exc:
            logger.warning("web seed non raggiungibile (%s)", exc.__class__.__name__)
            raise HTTPException(status_code=502, detail="Web seed non raggiungibile")
        if res.status_code not in (200, 206):
            await res.aclose()
            raise HTTPException(status_code=502, detail="Web seed non raggiungibile")
        out_headers = {k: v for k, v in res.headers.items() if k.lower() in _PASS_HEADERS}
        out_headers["Cache-Control"] = "no-store"
        out_headers["Content-Encoding"] = "identity"  # niente gzip: rovinerebbe le richieste Range

        async def body():
            try:
                async for chunk in res.aiter_bytes(64 * 1024):
                    yield chunk
            except httpx.HTTPError as exc:
                # A risposta già iniziata non si può più cambiare lo stato: si chiude il flusso
                # e il player riprende con una nuova richiesta Range.
                logger.warning("web seed interrotto (%s)", exc.__class__.__name__)
            finally:
                await res.aclose()

        if request.method == "HEAD":
            await res.aclose()
            return Response(status_code=res.status_code, headers=out_headers)
        return StreamingResponse(body(), status_code=res.status_code, headers=out_headers)

    # --- Gestione manuale delle sorgenti dal pannello admin (collezione torrent_sources) ---
    from datetime import datetime, timezone
    from bson import ObjectId

    col = db["torrent_sources"]
    from services.bunny_stream import VISIBLE_SOURCE, associate, register_bunny_stream
    from services.trailers.generated import initial_job, register_generated_trailers, worker_config

    register_generated_trailers(app, col)
    register_bunny_stream(app, col, fetch_tmdb, get_current_admin)

    def _oid(source_id: str):
        try:
            return ObjectId(source_id)
        except Exception:
            raise HTTPException(status_code=404, detail="Sorgente non trovata")

    @router.get("/api/admin/torrent/sources")
    async def admin_list_sources(_admin=Depends(get_current_admin)):
        rows = [_admin_row(r) for r in col.find({"_test": {"$ne": True}, **VISIBLE_SOURCE}).sort("created_at", -1).limit(500)]
        imports = [_admin_row(r) for r in col.find({"bunny_state": "pending"}).sort("created_at", -1).limit(100)]
        host, origin, token = worker_config()
        return {"items": rows, "bunny_imports": imports, "trailer_worker_configured": bool(host and origin.startswith("https://") and token)}

    @router.post("/api/admin/torrent/sources")
    async def admin_add_source(payload: AdminSourceInput, background_tasks: BackgroundTasks, admin=Depends(get_current_admin)):
        actor = str((admin or {}).get("email") or (admin or {}).get("username") or "admin")
        if payload.bunny_import_id:
            row = col.find_one({"_id": _oid(payload.bunny_import_id), "bunny_state": "pending"})
            if not row:
                raise HTTPException(409, "Il video Bunny è già associato o è stato rimosso.")
            if payload.media_type == "tv" and ((payload.season or 0) <= 0 or (payload.episode or 0) <= 0):
                raise HTTPException(422, "Per una serie indica stagione ed episodio")
            target = {"media_type": payload.media_type, "tmdb_id": payload.tmdb_id,
                      "season": payload.season if payload.media_type == "tv" else None,
                      "episode": payload.episode if payload.media_type == "tv" else None}
            result = associate(col, row, target, payload.title, payload.trailer_duration, actor)
            if not result:
                raise HTTPException(409, "Il video Bunny è già associato o è stato rimosso.")
            return _admin_row(result)
        match = MAGNET_RE.match(payload.magnet.strip())
        if not match and not payload.hls_url.strip():
            raise HTTPException(status_code=422, detail="Magnet link non valido")
        known = _known_open_sources().get(match.group(1).lower()) if match else None
        if payload.torrent_url or payload.webseeds:
            raise HTTPException(status_code=422, detail="I relay usano solo gli indirizzi del catalogo interno.")
        values = payload.model_dump()
        values["license"] = known.license if known else "Non verificata"
        values["origin"] = payload.origin.strip() or (known.origin if known else "Inserimento manuale")
        values["torrent_url"] = known.torrent_url if known else ""
        values["webseeds"] = known.webseeds if known else []
        try:
            data = TorrentSource(**values)
        except Exception as exc:
            raise HTTPException(status_code=422, detail=str(exc)[:300])
        if data.media_type == "tv" and (not data.season or not data.episode):
            raise HTTPException(status_code=422, detail="Per una serie indica stagione ed episodio")
        if data.media_type == "movie":
            data.season = None
            data.episode = None
        identity = {"hls_url": data.hls_url} if data.hls_url else {"info_hash": data.info_hash}
        if col.find_one({**identity, "media_type": data.media_type, "tmdb_id": data.tmdb_id,
                         "season": data.season, "episode": data.episode}):
            raise HTTPException(status_code=409, detail="Questa sorgente è già collegata a questo titolo")
        now = datetime.now(timezone.utc)
        doc = data.model_dump()
        if data.hls_url:
            doc["generated_trailer"] = initial_job(data.hls_url, payload.trailer_duration)
        doc.update({"info_hash": data.info_hash, "created_at": now, "updated_at": now,
                    "created_by": actor})
        res = col.insert_one(doc)
        doc["_id"] = res.inserted_id
        if data.enabled and data.info_hash:
            background_tasks.add_task(request_hls_preparation, data.info_hash)
        return _admin_row(doc)

    @router.post("/api/admin/torrent/sources/{source_id}/trailer")
    async def admin_generate_trailer(source_id: str, data: TrailerDuration, _admin=Depends(get_current_admin)):
        oid = _oid(source_id)
        row = col.find_one({"_id": oid, "hls_url": {"$type": "string", "$ne": ""}})
        if not row:
            raise HTTPException(404, "Sorgente HLS non trovata")
        job = initial_job(row["hls_url"], data.duration)
        if job["state"] == "unsupported":
            raise HTTPException(422, "Usa la playlist principale della libreria Bunny configurata.")
        changed = col.find_one_and_update(
            {"_id": oid, "enabled": True, "generated_trailer.state": {"$nin": ["queued", "processing", "ready"]}},
            {"$set": {"generated_trailer": job}},
            return_document=True,
        )
        if not changed:
            raise HTTPException(409, "La sorgente deve essere attiva e senza un trailer in coda, in elaborazione o pronto.")
        return _admin_row(changed)

    @router.patch("/api/admin/torrent/sources/{source_id}")
    async def admin_toggle_source(source_id: str, data: SourceToggle, background_tasks: BackgroundTasks, _admin=Depends(get_current_admin)):
        res = col.find_one_and_update({"_id": _oid(source_id), **VISIBLE_SOURCE},
                                      {"$set": {"enabled": data.enabled, "updated_at": datetime.now(timezone.utc)}},
                                      return_document=True)
        if not res:
            raise HTTPException(status_code=404, detail="Sorgente non trovata")
        if data.enabled and res.get("info_hash"):
            background_tasks.add_task(request_hls_preparation, res["info_hash"])
        return _admin_row(res)

    # --- Fonti automatiche: l'admin aggiunge solo la fonte, i torrent li trova il sito ---
    class FeedCreate(BaseModel):
        input: str = Field(min_length=2, max_length=300)

    def _feed_row(row: dict, counts: dict) -> dict:
        out = _admin_row(row)
        out["titles_found"] = counts.get(str(row["_id"]), 0)
        out["removable"] = row.get("kind") != "ia_all"
        return out

    def _feed_counts() -> dict:
        try:
            agg = db["torrent_auto_sources"].aggregate([{"$match": {"found": True}}, {"$group": {"_id": "$feed_id", "n": {"$sum": 1}}}])
            return {str(r["_id"]): r["n"] for r in agg if r.get("_id")}
        except Exception:
            return {}

    def _need_archive():
        if archive is None:
            raise HTTPException(status_code=503, detail="Ricerca automatica non disponibile su questo server")
        return archive

    @router.get("/api/admin/torrent/feeds")
    async def admin_list_feeds(_admin=Depends(get_current_admin)):
        prov = _need_archive()
        counts = _feed_counts()
        return {"items": [_feed_row(r, counts) for r in prov.feeds.find().sort("created_at", 1)]}

    @router.post("/api/admin/torrent/feeds")
    async def admin_add_feed(data: FeedCreate, admin=Depends(get_current_admin)):
        from torrent_archive import parse_feed_input
        prov = _need_archive()
        parsed = parse_feed_input(data.input)
        if not parsed:
            raise HTTPException(status_code=422, detail="Fonte non riconosciuta. Usa l'indirizzo di una collezione di Internet Archive (https://archive.org/details/...) oppure creator:Nome autore.")
        kind, value = parsed
        if prov.feeds.find_one({"kind": kind, "value": value}):
            raise HTTPException(status_code=409, detail="Questa fonte è già presente")
        try:
            label = await prov.check_feed(kind, value)
        except Exception:
            raise HTTPException(status_code=502, detail="Internet Archive non risponde: riprova tra poco")
        if not label:
            raise HTTPException(status_code=404, detail="Fonte non trovata su Internet Archive")
        now = datetime.now(timezone.utc)
        doc = {"kind": kind, "value": value, "label": label, "enabled": True, "created_at": now, "updated_at": now,
               "created_by": str((admin or {}).get("email") or (admin or {}).get("username") or "admin")}
        doc["_id"] = prov.feeds.insert_one(doc).inserted_id
        prov.clear_cache()
        return _feed_row(doc, {})

    @router.patch("/api/admin/torrent/feeds/{feed_id}")
    async def admin_toggle_feed(feed_id: str, data: SourceToggle, _admin=Depends(get_current_admin)):
        prov = _need_archive()
        res = prov.feeds.find_one_and_update({"_id": _oid(feed_id)},
                                             {"$set": {"enabled": data.enabled, "updated_at": datetime.now(timezone.utc)}},
                                             return_document=True)
        if not res:
            raise HTTPException(status_code=404, detail="Fonte non trovata")
        prov.clear_cache()
        return _feed_row(res, _feed_counts())

    @router.delete("/api/admin/torrent/feeds/{feed_id}")
    async def admin_delete_feed(feed_id: str, _admin=Depends(get_current_admin)):
        prov = _need_archive()
        row = prov.feeds.find_one({"_id": _oid(feed_id)})
        if not row:
            raise HTTPException(status_code=404, detail="Fonte non trovata")
        if row.get("kind") == "ia_all":
            raise HTTPException(status_code=400, detail="La ricerca su tutto l'archivio si può solo disattivare")
        prov.feeds.delete_one({"_id": row["_id"]})
        prov.clear_cache()
        return {"deleted": True}

    @router.delete("/api/admin/torrent/sources/{source_id}")
    async def admin_delete_source(source_id: str, _admin=Depends(get_current_admin)):
        oid = _oid(source_id)
        if col.update_one(
            {"_id": oid, "bunny_state": "linked"},
            {"$set": {"bunny_state": "removed", "enabled": False, "updated_at": datetime.now(timezone.utc)}},
        ).matched_count:
            return {"deleted": True}
        if col.delete_one({"_id": oid, "bunny_state": {"$exists": False}}).deleted_count == 0:
            raise HTTPException(status_code=404, detail="Sorgente non trovata")
        return {"deleted": True}

    from services.episode_markers import register_episode_markers
    register_episode_markers(router, db, get_current_admin)

    app.include_router(router)
