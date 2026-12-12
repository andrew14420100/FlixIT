"""Coda persistente dei trailer generati dalle sorgenti HLS dello Studio."""
import hmac
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Literal
from urllib.parse import urlsplit
from uuid import uuid4

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel

ARTIFACT = re.compile(r"[a-f0-9]{32}")
BUNNY_PLAYLIST = re.compile(r"/[0-9a-fA-F-]{36}/playlist\.m3u8")


def worker_config():
    host = os.environ.get("FLIXIT_TRAILER_BUNNY_HOST", "").strip().lower()
    origin = os.environ.get("FLIXIT_TRAILER_PUBLIC_ORIGIN", "").rstrip("/")
    token = os.environ.get("FLIXIT_TRAILER_WORKER_TOKEN", "")
    return host, origin, token


def supports_source(url, host):
    parsed = urlsplit(url or "")
    return bool(
        re.fullmatch(r"[a-z0-9-]+\.b-cdn\.net", host)
        and parsed.scheme == "https"
        and parsed.netloc.lower() == host
        and BUNNY_PLAYLIST.fullmatch(parsed.path)
        and not parsed.fragment
    )


def initial_job(url, duration):
    host, _, _ = worker_config()
    return {"state": "queued" if supports_source(url, host) else "unsupported", "duration": duration}


class Result(BaseModel):
    artifact: str
    state: Literal["ready", "failed"]
    error: Literal["processing", "source_short"] = "processing"


def register_generated_trailers(app, col):
    router = APIRouter()
    prefix = "/api/internal/generated-trailers"

    def authorize(request):
        host, origin, token = worker_config()
        if not host or not origin.startswith("https://") or not token or not hmac.compare_digest(
            request.headers.get("authorization", "").encode(), f"Bearer {token}".encode()
        ):
            raise HTTPException(404)

    @router.post(prefix + "/claim")
    def claim(request: Request):
        authorize(request)
        host, _, _ = worker_config()
        now = datetime.now(timezone.utc)
        artifact = uuid4().hex
        eligible = {"enabled": True, "_test": {"$ne": True}, "hls_url": {"$regex": rf"^https://{re.escape(host)}/", "$options": "i"}}
        col.update_many(
            {**eligible, "generated_trailer.state": "processing", "generated_trailer.until": {"$lte": now}, "generated_trailer.attempts": {"$gte": 3}},
            {"$set": {"generated_trailer.state": "failed", "generated_trailer.error": "processing"}},
        )
        row = col.find_one_and_update(
            {**eligible, "$or": [
                {"generated_trailer.state": "queued"},
                {"generated_trailer.state": "processing", "generated_trailer.until": {"$lte": now}, "generated_trailer.attempts": {"$lt": 3}},
            ]},
            {
                "$set": {"generated_trailer.state": "processing", "generated_trailer.artifact": artifact, "generated_trailer.until": now + timedelta(hours=2)},
                "$inc": {"generated_trailer.attempts": 1},
            },
            sort=[("created_at", 1)],
            return_document=True,
        )
        if not row:
            return {"job": None}
        return {"job": {
            "id": str(row["_id"]),
            "url": row["hls_url"],
            "duration": row["generated_trailer"]["duration"],
            "artifact": artifact,
        }}

    @router.put(prefix + "/{source_id}")
    def finish(source_id: str, result: Result, request: Request):
        authorize(request)
        if not ObjectId.is_valid(source_id) or not ARTIFACT.fullmatch(result.artifact):
            raise HTTPException(404)
        changes = {"generated_trailer.state": result.state}
        if result.state == "failed":
            changes["generated_trailer.error"] = result.error
        now = datetime.now(timezone.utc)
        matched = col.update_one(
            {"_id": ObjectId(source_id), "generated_trailer.artifact": result.artifact,
             "$or": [
                 {"generated_trailer.state": result.state},
                 {"generated_trailer.state": "processing", "generated_trailer.until": {"$gt": now}},
             ]},
            {"$set": changes, "$unset": {"generated_trailer.until": ""}},
        )
        if not matched.matched_count:
            raise HTTPException(409, "Incarico scaduto o rimosso")
        return {"ok": True}

    @router.get("/api/public/generated-trailer/{media_type}/{tmdb_id}")
    def get_trailer(media_type: Literal["movie", "tv"], tmdb_id: int, response: Response):
        _, origin, _ = worker_config()
        response.headers["Cache-Control"] = "no-store"
        if not origin.startswith("https://"):
            return {"url": None, "pending": False}
        row = col.find_one(
            {"media_type": media_type, "tmdb_id": tmdb_id, "enabled": True,
             "_test": {"$ne": True}, "generated_trailer.state": "ready"},
            {"generated_trailer": 1}, sort=[("season", 1), ("episode", 1), ("created_at", -1)],
        )
        job = (row or {}).get("generated_trailer", {})
        artifact = job.get("artifact", "")
        if ARTIFACT.fullmatch(artifact):
            return {"url": f"{origin}/{artifact}.mp4"}
        pending = col.find_one({
            "media_type": media_type, "tmdb_id": tmdb_id, "enabled": True, "_test": {"$ne": True},
            "generated_trailer.state": {"$in": ["queued", "processing"]},
        }, {"_id": 1})
        return {"url": None, "pending": bool(pending)}

    app.include_router(router)
