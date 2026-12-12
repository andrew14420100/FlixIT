"""Riceve i video pronti da Bunny Stream e li registra nello Studio."""
import hashlib
import hmac
import os
import re
from datetime import datetime, timezone
from uuid import UUID

import httpx
from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, ValidationError
from pymongo.errors import DuplicateKeyError

from services.trailers.generated import initial_job

DRAFT = {"bunny_state": "pending", "enabled": False}
VISIBLE_SOURCE = {"bunny_state": {"$nin": ["pending", "removed"]}}
TARGET = re.compile(r"^\[tmdb:(movie|tv):([1-9]\d{0,8})(?::([1-9]\d{0,3}):([1-9]\d{0,3}))?\]\s*")


class StreamEvent(BaseModel):
    VideoLibraryId: int = Field(strict=True, gt=0)
    VideoGuid: UUID
    Status: int = Field(strict=True)
    IsLiveStreamWebhook: bool = False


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


def register_bunny_stream(app, col, fetch_tmdb):
    router = APIRouter()

    @router.post("/api/webhooks/bunny-stream")
    async def stream_webhook(request: Request):
        key = os.environ.get("FLIXIT_BUNNY_STREAM_READ_KEY", "")
        library = os.environ.get("FLIXIT_BUNNY_STREAM_LIBRARY_ID", "")
        host = os.environ.get("FLIXIT_TRAILER_BUNNY_HOST", "").strip().lower()
        if not key or not library.isascii() or not library.isdecimal() or not re.fullmatch(r"[a-z0-9-]+\.b-cdn\.net", host):
            raise HTTPException(404)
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
        if event.VideoLibraryId != int(library):
            raise HTTPException(403)
        if event.IsLiveStreamWebhook or event.Status not in (3, 32):
            return {"status": "ignored"}

        guid = str(event.VideoGuid)
        oid = ObjectId(hashlib.sha256(f"bunny-stream:{library}:{guid}".encode()).hexdigest()[:24])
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
            title = str(info.get("title") or guid).strip()[:200] or guid
            try:
                col.update_one({"_id": oid}, {"$setOnInsert": {
                    **DRAFT, "title": title, "hls_url": f"https://{host}/{guid}/playlist.m3u8",
                    "created_at": now, "updated_at": now,
                }}, upsert=True)
            except DuplicateKeyError:
                pass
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
