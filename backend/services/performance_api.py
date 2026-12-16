"""Small, cache-friendly APIs used by the performance-sensitive frontend paths.

Card artwork comes from the TMDB image paths already attached to catalogue items.
"""
from __future__ import annotations

import asyncio
import os
import sys
from typing import Any

from fastapi import APIRouter, Body, HTTPException

TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/"

MAX_BATCH_ITEMS = 120
API_VERSION = "tmdb-artwork-batch-v1"
BUNDLE_CACHE_MAX = 30000
STARTUP_BACKGROUND_GRACE_SECONDS = 12.0
_bundle_cache: dict[tuple, dict] = {}
_asset_warm_inflight: set[tuple[str, int]] = set()
_asset_warm_tasks: set[asyncio.Task] = set()
_asset_warm_semaphore = asyncio.Semaphore(4)


def _media_type(raw: dict) -> str:
    value = str(raw.get("type") or raw.get("media_type") or "").lower()
    return "tv" if value == "tv" or "series" in value else "movie"


def _tmdb_id(raw: dict) -> int:
    try:
        return max(0, int(raw.get("tmdbId") or raw.get("tmdb_id") or raw.get("id") or 0))
    except Exception:
        return 0


def _tmdb_image(path, size: str):
    text = str(path or "").strip()
    if not text:
        return None
    if text.startswith(("http://", "https://")):
        return text
    return f"{TMDB_IMAGE_BASE}{size}/{text.lstrip('/')}"


def _bundle_uncached(raw: dict) -> dict | None:
    tmdb_id = _tmdb_id(raw)
    if not tmdb_id:
        return None
    media_type = _media_type(raw)
    title = str(raw.get("title") or raw.get("name") or "").strip()
    landscape = _tmdb_image(raw.get("backdrop_path"), "w780")
    poster = _tmdb_image(raw.get("poster_path"), "w500")
    background = _tmdb_image(raw.get("hero_backdrop_path") or raw.get("backdrop_path"), "original") or poster
    logo = _tmdb_image(raw.get("logo_path"), "w500")
    # Backdrop con logo gia incorporato (TMDB lo marca con la lingua it/en):
    # e la copertina hero, senza logo sovrapposto.
    titled = _tmdb_image(raw.get("titled_backdrop_path"), "original")
    return {
        "active": bool(landscape or poster),
        "type": media_type,
        "tmdbId": tmdb_id,
        "title": title,
        "provider_name": title,
        "backdrop_url": landscape,
        "poster_url": poster,
        "hero_backdrop_url": background,
        "detail_backdrop_url": background,
        "logo_url": logo,
        "titled_backdrop_url": titled,
        "titled_backdrop_path": raw.get("titled_backdrop_path"),
        "backdrop_source": "tmdb" if landscape else None,
        "poster_source": "tmdb" if poster else None,
        "hero_backdrop_source": "tmdb" if background else None,
        "logo_source": "tmdb" if logo else None,
        "landscape_card_ready": bool(landscape),
        "poster_card_ready": bool(poster),
        "card_ready": bool(landscape),
        "top10_ready": bool(poster),
        "complete": bool(landscape and poster),
        "version": API_VERSION,
    }


def _bundle(raw: dict) -> dict | None:
    return _bundle_uncached(raw)


def _install_nonblocking_enrichment(app) -> None:
    """Return list/catalogue JSON without waiting for cold per-title asset calls."""
    if getattr(app.state, "flixit_nonblocking_enrichment_registered", False):
        return
    try:
        import server_core as core
    except Exception:
        return

    fields = tuple(
        getattr(
            core,
            "ASSET_FIELDS",
            (
                "titled_backdrop_path",
                "logo_path",
                "trailer_key",
                "runtime",
                "number_of_seasons",
                "certification",
            ),
        )
    )
    media_assets = getattr(core, "media_assets", None)
    resolver = getattr(core, "get_media_assets", None)
    if media_assets is None or not callable(resolver):
        return

    async def warm_one(media_type: str, tmdb_id: int) -> None:
        key = (media_type, tmdb_id)
        try:
            async with _asset_warm_semaphore:
                await resolver(media_type, tmdb_id)
        except Exception:
            pass
        finally:
            _asset_warm_inflight.discard(key)

    def schedule_warm(keys: list[tuple[str, int]]) -> None:
        for key in keys[:12]:
            if key in _asset_warm_inflight:
                continue
            _asset_warm_inflight.add(key)
            task = asyncio.create_task(warm_one(*key))
            _asset_warm_tasks.add(task)
            task.add_done_callback(_asset_warm_tasks.discard)

    async def enrich_items_fast(items: list) -> list:
        if not items:
            return items

        movie_ids: list[int] = []
        tv_ids: list[int] = []
        seen: set[tuple[str, int]] = set()
        for item in items:
            if not isinstance(item, dict):
                continue
            tmdb_id = _tmdb_id(item)
            if not tmdb_id:
                continue
            media_type = _media_type(item)
            key = (media_type, tmdb_id)
            if key in seen:
                continue
            seen.add(key)
            (tv_ids if media_type == "tv" else movie_ids).append(tmdb_id)

        clauses = []
        if movie_ids:
            clauses.append({"type": "movie", "tmdbId": {"$in": movie_ids}})
        if tv_ids:
            clauses.append({"type": "tv", "tmdbId": {"$in": tv_ids}})

        cached_rows = []
        if clauses:
            projection = {"_id": 0, "type": 1, "tmdbId": 1, "backdrop_path": 1}
            projection.update({field: 1 for field in fields})
            try:
                cached_rows = list(media_assets.find({"$or": clauses}, projection))
            except Exception:
                cached_rows = []

        cached = {
            (str(row.get("type") or "movie"), int(row.get("tmdbId") or 0)): row
            for row in cached_rows
            if row.get("tmdbId")
        }
        missing: list[tuple[str, int]] = []

        for item in items:
            if not isinstance(item, dict):
                continue
            tmdb_id = _tmdb_id(item)
            if not tmdb_id:
                continue
            key = (_media_type(item), tmdb_id)
            assets = cached.get(key)
            for field in fields:
                if item.get(field) is None:
                    item[field] = (assets or {}).get(field)
            if not item.get("backdrop_path") and assets and assets.get("backdrop_path"):
                item["backdrop_path"] = assets.get("backdrop_path")
            if assets is None:
                missing.append(key)

        if missing:
            schedule_warm(missing)
        return items

    core.enrich_items = enrich_items_fast
    app.state.flixit_nonblocking_enrichment_registered = True


def _install_startup_load_shed(app) -> None:
    """Keep deploy-time maintenance from competing with the first users."""
    if getattr(app.state, "flixit_startup_load_shed_registered", False):
        return

    async def shed_startup_work() -> None:

        core = sys.modules.get("server_core")
        if core is None:
            return

        # The old startup loop also warmed nine Home rows independently. The
        # persistent Home snapshot already owns this job; leaving both enabled
        # doubled TMDB/catalogue work immediately after deploy.
        current_home_warm = getattr(core, "warm_home_rows", None)
        if callable(current_home_warm) and not getattr(current_home_warm, "_flixit_snapshot_owned", False):
            async def snapshot_owned_home_warm() -> None:
                return None
            snapshot_owned_home_warm._flixit_snapshot_owned = True
            snapshot_owned_home_warm._original = current_home_warm
            core.warm_home_rows = snapshot_owned_home_warm


    app.add_event_handler("startup", shed_startup_work)
    app.state.flixit_startup_load_shed_registered = True


def install_performance_api(app) -> bool:
    if getattr(app.state, "flixit_performance_api_registered", False):
        return True

    _install_startup_load_shed(app)
    _install_nonblocking_enrichment(app)
    router = APIRouter()

    @router.post("/api/public/artwork/batch", tags=["artwork"])
    async def artwork_batch(payload: dict = Body(...)):
        items = payload.get("items") if isinstance(payload, dict) else None
        if not isinstance(items, list):
            raise HTTPException(status_code=400, detail="items deve essere una lista")
        if len(items) > MAX_BATCH_ITEMS:
            raise HTTPException(status_code=400, detail=f"Massimo {MAX_BATCH_ITEMS} titoli per batch")

        out = []
        seen = set()
        for raw in items:
            if not isinstance(raw, dict):
                continue
            key = (_media_type(raw), _tmdb_id(raw))
            if not key[1] or key in seen:
                continue
            seen.add(key)
            row = _bundle(raw)
            if row is not None:
                out.append(row)

        return {
            "items": out,
            "count": len(out),
            "version": API_VERSION,
            "max_batch_size": MAX_BATCH_ITEMS,
        }

    app.include_router(router)
    app.state.flixit_performance_api_registered = True
    return True


__all__ = ["install_performance_api", "API_VERSION", "MAX_BATCH_ITEMS"]
