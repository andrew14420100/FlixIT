"""Riceve i video pronti da Bunny Stream e li registra nello Studio."""
import asyncio
import logging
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
from studio_dashboard import identify_target

DRAFT = {"bunny_state": "pending", "enabled": False}
VISIBLE_SOURCE = {"bunny_state": {"$nin": ["pending", "removed"]}}
TARGET = re.compile(r"^\[tmdb:(movie|tv):([1-9]\d{0,8})(?::([1-9]\d{0,3}):([1-9]\d{0,3}))?\]\s*")
CDN_HOST = re.compile(r"[a-z0-9-]+\.b-cdn\.net")
IMPORT_PAGE_SIZE = 100
TRAILER_SECONDS = 90
EPISODE_TAG = re.compile(r"\[s(\d{1,4})\]\s*\[e(\d{1,4})\]", re.I)
ENCODING_TAG = re.compile(r"\[(?:m?(?:2160|1440|1080|720|480)p|[248]k|id\d+)\]", re.I)


class StreamEvent(BaseModel):
    VideoLibraryId: int = Field(strict=True, gt=0)
    VideoGuid: UUID
    Status: int = Field(strict=True)
    IsLiveStreamWebhook: bool = False


class LibraryVideo(BaseModel):
    videoLibraryId: int
    guid: UUID
    title: str | None = ""
    status: int | None = None
    encodeProgress: int | None = None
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


def video_ready(video):
    """True solo per video Bunny davvero finiti.

    Attenzione ai due enum Bunny, diversi tra loro:
    - API lista video: status 4 = encoding finito (3 = transcoding in corso);
    - webhook: Status 3 = finito, 4 = singola risoluzione finita.
    Qui siamo nell'API lista: il 4 è il segnale principale, accettato solo a
    encoding completo per escludere i parziali; il 3 legacy è accettato solo
    con progresso 100 e risoluzioni disponibili.
    """
    progress = video.encodeProgress
    resolutions = bool(str(video.availableResolutions or "").strip())
    if video.status == 4:
        return progress is None or progress == 100
    if video.status == 3:
        return progress == 100 and resolutions
    if video.status is None:
        return progress == 100 and resolutions
    return False


def refresh_pending_title(col, row, title):
    """Allinea il titolo di un pending alla libreria Bunny (rinomina inclusa)."""
    title = str(title or "").strip()[:200]
    if not row or row.get("bunny_state") != "pending" or not title or row.get("title") == title:
        return row
    col.update_one(
        {"_id": row["_id"], "bunny_state": "pending"},
        {"$set": {"title": title, "updated_at": datetime.now(timezone.utc)}},
    )
    return {**row, "title": title}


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
    if fetch_tmdb is None:
        return None
    match = TARGET.match(name)
    if match:
        kind, identifier, season, episode = match.groups()
        if (kind == "tv") != bool(season):
            return None
        episode_tag = f"S{season}E{episode}" if season else ""
        stem = f"{episode_tag} [tmdb-{identifier}]"
    else:
        stem = re.sub(r"\.(?:mp4|mkv|mov|webm)$", "", name, flags=re.I)
        stem = ENCODING_TAG.sub(" ", EPISODE_TAG.sub(r"S\1E\2", stem))
        # Un intervallo o una stagione intera richiede un'associazione esplicita.
        if re.search(r"\bS\d+E\d+\s*(?:[-+]\s*E?\d|E\d)|\[[se]\d+\]", stem, re.I):
            return None
    try:
        key, title = await identify_target(fetch_tmdb, stem)
    except HTTPException as error:
        if error.status_code not in (400, 422):
            raise
        return None
    kind, identifier, *episode = key.split("/")
    return (
        {"media_type": kind, "tmdb_id": int(identifier), "season": int(episode[0]) if episode else None,
         "episode": int(episode[1]) if episode else None},
        str(title)[:200],
    )


async def associate_if_identified(col, row, fetch_tmdb):
    matched = await automatic_target(row["title"], fetch_tmdb)
    if not matched:
        return False
    target, title = matched
    try:
        return bool(associate(col, row, target, title, TRAILER_SECONDS, "Bunny Stream"))
    except HTTPException as error:
        if error.status_code != 409:
            raise
        return False


def save_resolution(col, row, resolutions):
    heights = [int(x) for x in re.findall(r"\b([1-9]\d{2,3})p?\b", str(resolutions or "").lower())]
    if row and heights:
        quality = f"{max(heights)}p"
        if row.get("quality") != quality:
            col.update_one({"_id": row["_id"]}, {"$set": {"quality": quality}})


def register_bunny_stream(app, col, fetch_tmdb, get_current_admin):
    router = APIRouter()

    async def sync_page(page):
        config = stream_config()
        if not config:
            raise HTTPException(503, "Configura libreria, chiave di sola lettura e host CDN di Bunny Stream.")
        key, library, host = config
        response = await library_page(library, key, page)
        imported = 0
        pending = []
        invalid = 0
        ready = 0
        for item in response.items or []:
            try:
                video = LibraryVideo.model_validate(item)
            except ValidationError:
                invalid += 1
                continue
            if video.videoLibraryId != library:
                continue
            if not video_ready(video):
                continue
            ready += 1
            oid = source_id(library, video.guid)
            row = col.find_one({"hls_url": f"https://{host}/{video.guid}/playlist.m3u8"})
            if not row:
                imported += record_pending(col, library, host, video.guid, video.title)
                row = col.find_one({"_id": oid})
            row = refresh_pending_title(col, row, video.title)
            save_resolution(col, row, video.availableResolutions)
            if row and row.get("bunny_state") == "pending":
                pending.append(row)
        semaphore = asyncio.Semaphore(4)

        async def try_associate(row):
            async with semaphore:
                return await associate_if_identified(col, row, fetch_tmdb)

        # Conserva i video importati anche se TMDB impiega troppo tempo.
        linked = 0
        if pending:
            tasks = [asyncio.create_task(try_associate(row)) for row in pending]
            try:
                done, _ = await asyncio.wait(tasks, timeout=12)
                linked = sum(task.result() for task in done)
            finally:
                for task in tasks:
                    if not task.done():
                        task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
        logging.getLogger("uvicorn.error").info(
            "Bunny pagina=%d totale=%d pronti=%d invalidi=%d nuovi=%d associati=%d in_attesa=%d",
            page, response.totalItems, ready, invalid, imported, linked, len(pending) - linked,
        )
        return {"imported": imported, "linked": linked,
                "next_page": page + 1 if page * IMPORT_PAGE_SIZE < response.totalItems else None}

    @router.post("/api/admin/torrent/sources/bunny/import")
    async def import_library(page: int = Query(1, ge=1), _admin=Depends(get_current_admin)):
        return await sync_page(page)

    async def reconcile():
        await asyncio.sleep(10)
        while True:
            try:
                page = 1
                while page:
                    result = await sync_page(page)
                    page = result["next_page"]
                    if page:
                        await asyncio.sleep(1)
            except Exception as exc:
                logging.getLogger(__name__).warning("Sincronizzazione Bunny interrotta (%s)", type(exc).__name__)
            await asyncio.sleep(300)

    task = None

    @app.on_event("startup")
    async def start_sync():
        nonlocal task
        if not stream_config():
            logging.getLogger("uvicorn.error").info("Bunny sync inattiva: configurazione assente o incompleta")
            return
        if task is None or task.done():
            task = asyncio.create_task(reconcile())

    @app.on_event("shutdown")
    async def stop_sync():
        nonlocal task
        if task is not None:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            task = None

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
        try:
            info = await video_info(event, key)
        except HTTPException:
            if not row:
                raise
            info = None  # il pending esiste già: si prova comunque ad associarlo
        if info is None and not row:
            return {"status": "ignored"}
        if not row:
            record_pending(col, library, host, guid, (info or {}).get("title"))
            row = col.find_one({"_id": oid, "bunny_state": "pending"})
        if info:
            row = refresh_pending_title(col, row, info.get("title"))
            save_resolution(col, row, info.get("availableResolutions"))
        if row and await associate_if_identified(col, row, fetch_tmdb):
            return {"status": "linked"}
        return {"status": "received"}

    app.include_router(router)
