"""Sorgenti video BitTorrent (WebTorrent) per il player di FlixIT.

Modulo separato e disattivabile:
  - impostazione `webtorrent_enabled` (pannello admin > Impostazioni), oppure
  - variabile d'ambiente FLIXIT_WEBTORRENT=off, che lo spegne sempre.

Le sorgenti arrivano da "fornitori" registrati in PROVIDERS. Ognuno risponde solo per i
titoli che conosce, con un indice per id TMDB: il costo di una ricerca non cresce con la
dimensione del catalogo. Per aggiungere una nuova sorgente autorizzata basta scrivere un
nuovo fornitore (o inserire righe nella collezione MongoDB `torrent_sources`) senza
toccare il player.

Ogni sorgente deve avere una licenza che ne permetta la distribuzione (campo `license`).
"""
import json
import os
import re
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

SETTING_KEY = "webtorrent_enabled"
MAGNET_RE = re.compile(r"^magnet:\?xt=urn:btih:([0-9a-fA-F]{40}|[A-Za-z2-7]{32})(&|$)")
CATALOG_FILE = Path(__file__).with_name("torrent_catalog.json")


class TorrentSource(BaseModel):
    media_type: str = Field(pattern="^(movie|tv)$")
    tmdb_id: int = Field(gt=0)
    season: Optional[int] = None
    episode: Optional[int] = None
    title: str = Field(min_length=1, max_length=200)
    magnet: str = Field(min_length=20, max_length=4000)
    file_hint: str = Field(default="", max_length=200)  # parte del nome del file video nel torrent
    license: str = Field(min_length=2, max_length=120)
    origin: str = Field(min_length=2, max_length=300)  # chi distribuisce il file (fonte verificata)
    quality: str = Field(default="", max_length=20)
    enabled: bool = True

    @field_validator("magnet")
    @classmethod
    def _magnet(cls, value: str) -> str:
        if not MAGNET_RE.match(value.strip()):
            raise ValueError("Magnet link non valido")
        return value.strip()

    def public(self) -> dict:
        return {
            "title": self.title,
            "magnet": self.magnet,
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


def find_sources(media_type, tmdb_id, season=None, episode=None) -> list:
    seen, out = set(), []
    for provider in PROVIDERS:
        try:
            for source in provider.lookup(media_type, tmdb_id, season, episode):
                if source.magnet in seen:
                    continue
                seen.add(source.magnet)
                out.append(dict(source.public(), provider=provider.name))
        except Exception:
            continue  # un fornitore guasto non blocca gli altri
    return out


router = APIRouter()


class SettingsUpdate(BaseModel):
    enabled: bool


def register(app, db, get_current_admin, get_setting, set_setting):
    global _get_setting, _set_setting
    _get_setting, _set_setting = get_setting, set_setting
    PROVIDERS.clear()
    PROVIDERS.append(StaticCatalogProvider(CATALOG_FILE))
    PROVIDERS.append(MongoProvider(db))

    @router.get("/api/public/torrent/status")
    async def torrent_status():
        return {"enabled": is_enabled()}

    @router.get("/api/public/torrent/movie/{tmdb_id}")
    async def torrent_movie(tmdb_id: int):
        if not is_enabled():
            return {"enabled": False, "sources": []}
        return {"enabled": True, "sources": find_sources("movie", tmdb_id)}

    @router.get("/api/public/torrent/tv/{tmdb_id}/{season}/{episode}")
    async def torrent_tv(tmdb_id: int, season: int, episode: int):
        if not is_enabled():
            return {"enabled": False, "sources": []}
        return {"enabled": True, "sources": find_sources("tv", tmdb_id, season, episode)}

    @router.get("/api/admin/torrent/settings")
    async def admin_torrent_settings(_admin=Depends(get_current_admin)):
        return {"enabled": is_enabled(), "forced_off_by_env": _env_off()}

    @router.put("/api/admin/torrent/settings")
    async def admin_update_torrent_settings(data: SettingsUpdate, _admin=Depends(get_current_admin)):
        if _env_off() and data.enabled:
            raise HTTPException(status_code=409, detail="Disattivato dal server (FLIXIT_WEBTORRENT=off)")
        set_setting(SETTING_KEY, bool(data.enabled))
        return {"enabled": is_enabled(), "forced_off_by_env": _env_off()}

    app.include_router(router)
