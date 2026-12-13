"""Riceve i video pronti da Bunny Stream e li registra nello Studio."""
import asyncio
import ipaddress
import logging
import hashlib
import hmac
import os
import re
from datetime import datetime, timezone
from urllib.parse import unquote, urlsplit, urlunsplit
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
FETCH_MAX_ITEMS = 200
FETCH_VIDEO_EXTENSIONS = (".mp4", ".mkv", ".mov", ".webm", ".m4v", ".avi")
FETCH_BLOCKED_HOST = "altapremium.tv"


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


class FetchUrlItem(BaseModel):
    # Limiti e validazione semantica sono per-item: un errore in una riga non
    # deve impedire il report (e l'import) delle altre.
    title: str = Field(default="", max_length=1000)
    url: str = Field(default="", max_length=8192)


class FetchUrlRequest(BaseModel):
    items: list[FetchUrlItem] = Field(min_length=1, max_length=FETCH_MAX_ITEMS)
    rights_confirmed: bool = False


def stream_config():
    key = os.environ.get("FLIXIT_BUNNY_STREAM_READ_KEY", "")
    library = os.environ.get("FLIXIT_BUNNY_STREAM_LIBRARY_ID", "")
    host = os.environ.get("FLIXIT_TRAILER_BUNNY_HOST", "").strip().lower()
    if key and re.fullmatch(r"[1-9][0-9]{0,15}", library) and CDN_HOST.fullmatch(host):
        return key, int(library), host
    return None


def fetch_write_config():
    """(write_key, library_id) per l'import da URL; la read key non basta."""
    key = os.environ.get("FLIXIT_BUNNY_STREAM_WRITE_KEY", "").strip()
    library = os.environ.get("FLIXIT_BUNNY_STREAM_LIBRARY_ID", "").strip()
    if key and re.fullmatch(r"[1-9][0-9]{0,15}", library):
        return key, int(library)
    return None


def fetch_config_status():
    library = os.environ.get("FLIXIT_BUNNY_STREAM_LIBRARY_ID", "").strip()
    return {
        "configured": fetch_write_config() is not None,
        "write_key_configured": bool(os.environ.get("FLIXIT_BUNNY_STREAM_WRITE_KEY", "").strip()),
        "library_configured": bool(re.fullmatch(r"[1-9][0-9]{0,15}", library)),
        "max_items": FETCH_MAX_ITEMS,
    }


def normalize_title_key(title):
    value = TARGET.sub("", str(title or "").strip())
    value = " ".join(value.casefold().split())
    return re.sub(r"\.(?:mp4|mkv|mov|webm|m4v|avi)$", "", value)


def validate_fetch_item(item):
    """Valida un link diretto; restituisce (dati, errore) senza mai loggare l'URL."""
    title = " ".join(str(item.title or "").strip().split())
    raw_url = str(item.url or "").strip()
    if not 1 <= len(title) <= 200:
        return None, "Il titolo deve avere da 1 a 200 caratteri."
    if not raw_url or any(ord(char) <= 32 for char in raw_url):
        return None, "URL non valido."
    try:
        parsed = urlsplit(raw_url)
        port = parsed.port
    except ValueError:
        return None, "URL non valido."
    if parsed.scheme.lower() not in ("http", "https") or not parsed.hostname:
        return None, "Serve un URL http o https con host valido."
    if parsed.username or parsed.password:
        return None, "L'URL non deve contenere credenziali."
    host = parsed.hostname.rstrip(".").lower()
    if "%" in host:
        return None, "URL non valido."
    if host == FETCH_BLOCKED_HOST or host.endswith("." + FETCH_BLOCKED_HOST):
        return None, "Questa sorgente non è accettata: usa un link diretto a un file di cui hai i diritti."
    if host == "localhost" or host.endswith(".localhost") or host.endswith(".local"):
        return None, "Gli host locali non sono accettati."
    # IP letterali (anche forme numeriche alternative tipo 2130706433 o 0x7f000001):
    # Bunny deve raggiungere un host pubblico, mai indirizzi interni.
    labels = host.split(".")
    numeric_host = all(re.fullmatch(r"(?:0x[0-9a-f]+|\d+)", label) for label in labels)
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        address = None
    if address is not None and not address.is_global:
        return None, "Gli indirizzi IP privati o riservati non sono accettati."
    if address is None and numeric_host:
        return None, "Gli indirizzi IP privati o riservati non sono accettati."
    if not unquote(parsed.path).lower().endswith(FETCH_VIDEO_EXTENSIONS):
        return None, "Serve il link diretto al file, non la pagina/player."
    scheme = parsed.scheme.lower()
    netloc = f"[{host}]" if ":" in host else host
    if port and not ((scheme == "http" and port == 80) or (scheme == "https" and port == 443)):
        netloc = f"{netloc}:{port}"
    normalized_url = urlunsplit((scheme, netloc, parsed.path, parsed.query, ""))
    return {
        "title": title,
        "title_key": normalize_title_key(title),
        "url": raw_url,
        "url_hash": hashlib.sha256(normalized_url.encode()).hexdigest(),
        "host": host,
    }, None


async def fetch_video_url(library, key, title, url):
    """Accoda su Bunny il recupero di un file remoto.

    Restituisce (guid, errore, stop): stop=True per errori di configurazione,
    autenticazione o limite Bunny, così il batch non continua a martellare.
    Il corpo della risposta Bunny non viene mai propagato/loggato: potrebbe
    riecheggiare l'URL firmato.
    """
    endpoint = f"https://video.bunnycdn.com/library/{library}/videos/fetch"
    try:
        async with httpx.AsyncClient(timeout=30, follow_redirects=False) as client:
            response = await client.post(
                endpoint,
                headers={"AccessKey": key, "Accept": "application/json",
                         "Content-Type": "application/json"},
                json={"url": url, "title": title},
            )
    except httpx.HTTPError:
        return None, "Bunny non raggiungibile: riprova più tardi.", False
    if response.status_code in (200, 201, 202):
        guid = None
        try:
            data = response.json()
        except ValueError:
            data = {}
        if isinstance(data, dict):
            candidate = data.get("guid") or data.get("videoGuid") or data.get("id")
            if candidate:
                guid = str(candidate)[:100]
        return guid, None, False
    if response.status_code in (401, 403):
        return None, "Chiave di scrittura Bunny rifiutata: controlla FLIXIT_BUNNY_STREAM_WRITE_KEY su Render.", True
    if response.status_code == 404:
        return None, "Libreria Bunny non trovata: controlla FLIXIT_BUNNY_STREAM_LIBRARY_ID su Render.", True
    if response.status_code == 429:
        return None, "Limite Bunny raggiunto: attendi e riprova gli item in errore.", True
    if response.status_code >= 500:
        return None, "Bunny ha risposto con un errore temporaneo: riprova più tardi.", False
    return None, "Bunny ha rifiutato questo link: verifica che sia un file video diretto e ancora valido.", False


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
    imports_col = col.database["bunny_url_imports"]
    try:
        imports_col.create_index("url_hash", unique=True)
        imports_col.create_index([("title_key", 1), ("status", 1)])
    except Exception:
        pass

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

    @router.get("/api/admin/torrent/sources/bunny/fetch-url/status")
    async def fetch_url_status(_admin=Depends(get_current_admin)):
        return fetch_config_status()

    @router.post("/api/admin/torrent/sources/bunny/fetch-url")
    async def fetch_url_import(payload: FetchUrlRequest, admin=Depends(get_current_admin)):
        config = fetch_write_config()
        if not config:
            if not os.environ.get("FLIXIT_BUNNY_STREAM_WRITE_KEY", "").strip():
                raise HTTPException(
                    503,
                    "Import da link non configurato: aggiungi su Render "
                    "FLIXIT_BUNNY_STREAM_WRITE_KEY con la chiave API completa della "
                    "libreria Bunny Stream (non quella di sola lettura).",
                )
            raise HTTPException(
                503,
                "Import da link non configurato: aggiungi su Render "
                "FLIXIT_BUNNY_STREAM_LIBRARY_ID con l'ID numerico della libreria Bunny Stream.",
            )
        if payload.rights_confirmed is not True:
            raise HTTPException(422, "Conferma di avere i diritti sui contenuti da importare.")
        key, library = config
        actor = str((admin or {}).get("email") or (admin or {}).get("id")
                    or (admin or {}).get("username") or "admin")
        results = [None] * len(payload.items)
        candidates = []
        seen_urls, seen_titles = set(), set()
        for index, item in enumerate(payload.items):
            data, error = validate_fetch_item(item)
            title = " ".join(str(item.title or "").strip().split())[:200]
            if error:
                results[index] = {"title": title, "status": "error", "message": error, "guid": None}
                continue
            if data["url_hash"] in seen_urls or data["title_key"] in seen_titles:
                results[index] = {"title": data["title"], "status": "duplicate",
                                  "message": "Duplicato nello stesso invio.", "guid": None}
                continue
            seen_urls.add(data["url_hash"])
            seen_titles.add(data["title_key"])
            candidates.append((index, data))

        if candidates:
            # Titoli già nelle sorgenti locali (pending/linked): niente doppioni.
            local_titles = {
                normalize_title_key(row.get("title"))
                for row in col.find({"title": {"$exists": True}}, {"title": 1, "bunny_state": 1})
                if row.get("bunny_state") != "removed" and row.get("title")
            }
            previous = list(imports_col.find(
                {"status": {"$in": ["queued", "success"]},
                 "$or": [{"url_hash": {"$in": [d["url_hash"] for _, d in candidates]}},
                         {"title_key": {"$in": [d["title_key"] for _, d in candidates]}}]},
                {"url_hash": 1, "title_key": 1},
            ))
            previous_urls = {row.get("url_hash") for row in previous}
            previous_titles = {row.get("title_key") for row in previous}
            still = []
            for index, data in candidates:
                if data["title_key"] in local_titles:
                    results[index] = {"title": data["title"], "status": "duplicate",
                                      "message": "Titolo già presente nelle sorgenti locali.", "guid": None}
                elif data["url_hash"] in previous_urls or data["title_key"] in previous_titles:
                    results[index] = {"title": data["title"], "status": "duplicate",
                                      "message": "Già importato o in coda su Bunny.", "guid": None}
                else:
                    still.append((index, data))
            candidates = still

        # Prenota gli item come queued prima della chiamata Bunny: due invii
        # simultanei dello stesso link non creano due video. Gli errori restano
        # ritentabili (la prenotazione successiva li riattiva).
        claimed = []
        for index, data in candidates:
            now = datetime.now(timezone.utc)
            fields = {"title": data["title"], "title_key": data["title_key"], "host": data["host"],
                      "status": "queued", "guid": None, "error": None,
                      "created_by": actor, "updated_at": now}
            updated = imports_col.update_one(
                {"url_hash": data["url_hash"], "status": "error"},
                {"$set": fields, "$inc": {"attempts": 1}},
            )
            if not updated.matched_count:
                try:
                    imports_col.insert_one({**fields, "url_hash": data["url_hash"],
                                            "attempts": 1, "created_at": now})
                except DuplicateKeyError:
                    results[index] = {"title": data["title"], "status": "duplicate",
                                      "message": "Già importato o in coda su Bunny.", "guid": None}
                    continue
            claimed.append((index, data))

        stop_message = None
        semaphore = asyncio.Semaphore(3)

        async def run_one(index, data):
            nonlocal stop_message
            if stop_message:
                guid, error = None, stop_message
            else:
                async with semaphore:
                    if stop_message:
                        guid, error = None, stop_message
                    else:
                        guid, error, stop = await fetch_video_url(
                            library, key, data["title"], data["url"])
                        if stop and not stop_message:
                            stop_message = error
            now = datetime.now(timezone.utc)
            if error:
                imports_col.update_one(
                    {"url_hash": data["url_hash"]},
                    {"$set": {"status": "error", "error": error, "guid": None, "updated_at": now}},
                )
                results[index] = {"title": data["title"], "status": "error",
                                  "message": error, "guid": None}
            else:
                imports_col.update_one(
                    {"url_hash": data["url_hash"]},
                    {"$set": {"status": "success", "error": None, "guid": guid, "updated_at": now}},
                )
                results[index] = {"title": data["title"], "status": "queued",
                                  "message": "In coda su Bunny: comparirà nel catalogo a codifica finita.",
                                  "guid": guid}

        if claimed:
            # Il primo item fa da prova: se chiave/libreria sono sbagliate ci
            # fermiamo subito invece di chiamare Bunny per tutto il batch.
            await run_one(*claimed[0])
            if len(claimed) > 1:
                await asyncio.gather(*(run_one(index, data) for index, data in claimed[1:]))

        summary = {"total": len(results),
                   "queued": sum(r["status"] == "queued" for r in results),
                   "duplicate": sum(r["status"] == "duplicate" for r in results),
                   "error": sum(r["status"] == "error" for r in results)}
        logging.getLogger("uvicorn.error").info(
            "Bunny fetch-url totale=%d in_coda=%d duplicati=%d errori=%d",
            summary["total"], summary["queued"], summary["duplicate"], summary["error"],
        )
        return {"items": results, "summary": summary}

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
