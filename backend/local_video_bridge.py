import json
import logging
import os
import re
from urllib.parse import urlsplit

import httpx

from fastapi import Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask

BASE = "http://127.0.0.1:8095"
logger = logging.getLogger("local_video_bridge")

KEY = re.compile(
    r"(movie/[1-9]\d{0,11}|tv/[1-9]\d{0,11}/[1-9]\d{0,11}/[1-9]\d{0,11})"
)

def configured_hls_sources():
    try:
        sources = json.loads(os.getenv("FLIXIT_HLS_SOURCES", "{}"))
    except ValueError:
        logger.warning("FLIXIT_HLS_SOURCES non contiene JSON valido")
        return {}
    if not isinstance(sources, dict):
        logger.warning("FLIXIT_HLS_SOURCES deve essere un oggetto JSON")
        return {}

    valid = {}
    for key, url in sources.items():
        if not KEY.fullmatch(key) or not isinstance(url, str):
            continue
        if any(char.isspace() or char == "\\" for char in url):
            continue
        try:
            parts = urlsplit(url)
            if (parts.scheme == "https" and parts.hostname and not parts.username
                    and parts.password is None and not parts.fragment
                    and parts.path.lower().endswith(".m3u8")):
                valid[key] = url
        except ValueError:
            continue
    return valid


def install_local_video_bridge(app, get_current_user):
    hls_sources = configured_hls_sources()

    @app.get("/api/local-video/resolve/{key:path}")
    async def resolve(key: str, user=Depends(get_current_user)):
        if not KEY.fullmatch(key):
            raise HTTPException(400, "Identificativo non valido")

        if key in hls_sources:
            url = hls_sources[key]
            return {"success": True, "stream": url, "streamUrl": url,
                    "type": "hls", "source": "configured-hls"}

        try:
            async with httpx.AsyncClient(
                timeout=10, trust_env=False
            ) as client:
                response = await client.get(
                    f"{BASE}/api/player/{key}"
                )
        except httpx.HTTPError:
            raise HTTPException(503, "Server video non disponibile")

        if response.status_code == 404:
            raise HTTPException(404, "Video non presente")
        if response.status_code != 200:
            raise HTTPException(502, "Server video in errore")

        try:
            data = response.json()
            query = str(data["stream"]).partition("?")[2]
        except (ValueError, KeyError, TypeError):
            raise HTTPException(502, "Risposta del server video non valida")
        data["stream"] = f"/api/local-video/media/{key}.mp4?{query}"
        data["streamUrl"] = data["stream"]
        return data

    @app.api_route(
        "/api/local-video/media/{path:path}",
        methods=["GET", "HEAD"]
    )
    async def media(path: str, request: Request):
        if not path.endswith(".mp4") or not KEY.fullmatch(path[:-4]):
            raise HTTPException(400, "Percorso non valido")

        headers = {}
        if request.headers.get("range"):
            headers["Range"] = request.headers["range"]

        client = httpx.AsyncClient(
            timeout=60, trust_env=False
        )

        try:
            upstream = await client.send(
                client.build_request(
                    request.method,
                    f"{BASE}/media/{path}",
                    params={
                        "token": request.query_params.get("token", ""),
                        "expires": request.query_params.get("expires", "")
                    },
                    headers=headers
                ),
                stream=True
            )
        except httpx.HTTPError:
            await client.aclose()
            raise HTTPException(503, "Server video non disponibile")

        async def body():
            try:
                async for chunk in upstream.aiter_raw():
                    yield chunk
            except httpx.HTTPError as exc:
                # Stato già inviato: si chiude il flusso, il player riprende con una nuova richiesta Range.
                logger.warning("flusso video interrotto (%s)", exc.__class__.__name__)

        async def close():
            await upstream.aclose()
            await client.aclose()

        allowed = {
            "content-type", "content-length",
            "content-range", "accept-ranges",
            "cache-control"
        }

        return StreamingResponse(
            body(),
            status_code=upstream.status_code,
            headers={
                k: v for k, v in upstream.headers.items()
                if k.lower() in allowed
            },
            background=BackgroundTask(close)
        )
