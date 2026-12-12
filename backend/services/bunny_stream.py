"""Riceve i video pronti da Bunny Stream e li registra nello Studio."""
import hashlib
import hmac
import os
import re
from datetime import datetime, timezone
from uuid import UUID

import httpx
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, ValidationError
from pymongo.errors import DuplicateKeyError

from services.trailers.generated import initial_job

DRAFT = {"bunny_state": "pending", "enabled": False}
VISIBLE_SOURCE = {"bunny_state": {"$nin": ["pending", "removed"]}}
TARGET = re.compile(r"^\[tmdb:(movie|tv):([1-9]\d{0,8})(?::([1-9]\d{0,3}):([1-9]\d{0,3}))?\]\s*")
CDN_HOST = re.compile(r"[a-z0-9-]+\.b-cdn\.net")
IMPORT_PAGE_SIZE = 100


class StreamEvent(BaseModel):
    VideoLibraryId: int = Field(strict=True, gt=0)
    VideoGuid: UUID
    Status: int = Field(strict=True)
    IsLiveStreamWebhook: bool = False


class LibraryVideo(BaseModel):
    videoLibraryId: int
    guid: UUID
    title: str = ""
    encodeProgress: int = 0
    availableResolutions: str | None = None


class LibraryPage(BaseModel):
    totalItems: int
    items: list[dict] | None = None


def stream_config():
    key = os.environ.get("FLIXIT_BUNNY_STREAM_READ_KEY", "")
    library = os.environ.get("FLIXIT_BUNNY_STREAM_LIBRARY_ID", "")
    host = os.environ.get("FLIXIT_TRAILER_BUNNY_HOST", "").strip().lower()
    if key and re.fullmatch(r"[1-9][0-9]{0,15}", library) and CDN_HOST.fullmatch(host):
        return key, int(library), host
    return None


def source_id(library, guid):
    return ObjectId(hashlib.sha256(f"bunny-stream:{library}:{guid}".encode()).hexdigest()[:24])


def record_pending(col, library, host, guid, title):
    now = datetime.now(timezone.utc)
    title = str(title or guid).strip()[:200] or str(guid)
    try:
        result = col.update_one({"_id": source_id(library, guid)}, {"$setOnInsert": {
            **DRAFT, "title": title, "hls_url": f"https://{host}/{guid}/playlist.m3u8",
            "created_at": now, "updated_at": now,
        }}, upsert=True)
    except DuplicateKeyError:
        return False
    return result.upserted_id is not None


def associate(col, row, target, title, duration, actor):
    identity = {**target, "hls_url": row["hls_url"]}
    if col.find_one({**identity, **VISIBLE_SOURCE, "_id": {"$ne": row["_id"]}}, {"_id": 1}):
        raise HTTPException(409, "Questa sorgente è già collegata a questo titolo")
    return col.find_one_and_update(
        {"_id": row["_id"], "bunny_state": "pending"},
        {"$set": {
            **target, "title": title, "bunny_state": "linked", "enabled": True,
            "license": "Non verificata", "origin": "Bunny Stream", "info_hash": "",
            "generated_trailer": initial_job(row["hls_url"], duration),
            "updated_at": datetime.now(timezone.utc), "created_by": actor,
        }},
        return_document=True,
    )


async def video_info(event, key):
    url = f"https://video.bunnycdn.com/library/{event.VideoLibraryId}/videos/{event.VideoGuid}"
    try:
        async with httpx.AsyncClient(timeout=5, follow_redirects=False) as client:
            response = await client.get(url, headers={"AccessKey": key, "Accept": "application/json"})
            if response.status_code == 404:
                return None
            response.raise_for_status()
            return response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Metadati Bunny Stream temporaneamente non disponibili")


async def library_page(library, key, page):
    url = f"https://video.bunnycdn.com/library/{library}/videos"
    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=False) as client:
            response = await client.get(url, headers={"AccessKey": key, "Accept": "application/json"},
                                        params={"page": page, "itemsPerPage": IMPORT_PAGE_SIZE})
            if response.status_code in (401, 403):
                raise HTTPException(502, "Bunny ha rifiutato la chiave di sola lettura della libreria.")
            if response.status_code == 404:
                raise HTTPException(502, "Bunny non ha trovato la libreria configurata.")
            response.raise_for_status()
            return LibraryPage.model_validate_json(response.content)
    except (httpx.HTTPError, ValidationError):
        raise HTTPException(503, "Libreria Bunny Stream temporaneamente non disponibile")


async def automatic_target(name, fetch_tmdb):
    match = TARGET.match(name)
    if not match or fetch_tmdb is None:
        return None
    kind, identifier, season, episode = match.groups()
    if (kind == "tv") != bool(season):
        return None
    path = f"/{kind}/{identifier}"
    info = await fetch_tmdb(path)
    if str((info or {}).get("id")) != identifier:
        return None
    if season:
        entry = await fetch_tmdb(f"{path}/season/{season}/episode/{episode}")
        if (entry or {}).get("episode_number") != int(episode):
            return None
    return (
        {"media_type": kind, "tmdb_id": int(identifier), "season": int(season) if season else None,
         "episode": int(episode) if episode else None},
        str(info.get("title") or info.get("name") or name[match.end():] or name)[:200],
    )


def register_bunny_stream(app, col, fetch_tmdb, get_current_admin):
    router = APIRouter()

    @router.post("/api/admin/torrent/sources/bunny/import")
    async def import_library(page: int = Query(1, ge=1), _admin=Depends(get_current_admin)):
        config = stream_config()
        if not config:
            raise HTTPException(503, "Configura libreria, chiave di sola lettura e host CDN di Bunny Stream.")
        key, library, host = config
        response = await library_page(library, key, page)
        imported = 0
        for item in response.items or []:
            try:
                video = LibraryVideo.model_validate(item)
            except ValidationError:
                continue
            if video.videoLibraryId != library or video.encodeProgress != 100 or not video.availableResolutions:
                continue
            if col.find_one({"hls_url": f"https://{host}/{video.guid}/playlist.m3u8"}, {"_id": 1}):
                continue
            imported += record_pending(col, library, host, video.guid, video.title)
        return {"imported": imported, "next_page": page + 1 if page * IMPORT_PAGE_SIZE < response.totalItems else None}

    @router.post("/api/webhooks/bunny-stream")
    async def stream_webhook(request: Request):
        config = stream_config()
        if not config:
            raise HTTPException(404)
        key, library, host = config
        supplied = request.headers.get("x-bunnystream-signature", "")
        if (
            request.headers.get("x-bunnystream-signature-version") != "v1"
            or request.headers.get("x-bunnystream-signature-algorithm") != "hmac-sha256"
            or not re.fullmatch(r"[0-9a-f]{64}", supplied)
        ):
            raise HTTPException(401)
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > 16384:
                raise HTTPException(413)
            body.extend(chunk)
        if not hmac.compare_digest(supplied, hmac.digest(key.encode(), body, "sha256").hex()):
            raise HTTPException(401)
        try:
            event = StreamEvent.model_validate_json(body)
        except ValidationError:
            raise HTTPException(400, "Evento Bunny Stream non valido")
        if event.VideoLibraryId != library:
            raise HTTPException(403)
        if event.IsLiveStreamWebhook or event.Status not in (3, 32):
            return {"status": "ignored"}

        guid = event.VideoGuid
        oid = source_id(library, guid)
        now = datetime.now(timezone.utc)
        if event.Status == 32:
            col.update_one({"_id": oid}, {"$set": {
                "bunny_state": "removed", "enabled": False, "updated_at": now,
            }}, upsert=True)
            return {"status": "removed"}

        row = col.find_one({"_id": oid})
        if row and row.get("bunny_state") != "pending":
            return {"status": "ignored"}
        if not row:
            info = await video_info(event, key)
            if info is None:
                return {"status": "ignored"}
            record_pending(col, library, host, guid, info.get("title"))
            row = col.find_one({"_id": oid, "bunny_state": "pending"})
        if row and (matched := await automatic_target(row["title"], fetch_tmdb)):
            target, title = matched
            try:
                if associate(col, row, target, title, 90, "Bunny Stream"):
                    return {"status": "linked"}
            except HTTPException as error:
                if error.status_code != 409:
                    raise
        return {"status": "received"}

    app.include_router(router)
