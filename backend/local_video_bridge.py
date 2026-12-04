import os
import re
import asyncio
import xml.etree.ElementTree as ET
from urllib.parse import quote
import httpx

from fastapi import Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask

JACKETT_URL = os.getenv("https://jackett-latest-6e3x.onrender.com/", "https://jackett-latest-6e3x.onrender.com").rstrip("/")
JACKETT_API_KEY = os.getenv("o4rvfckarb9az8h2z23ujfwcff7adct0", "").strip()
REALDEBRID_TOKEN = os.getenv("JCTNAPFWXCZDQTABHCKQKIRVMETOXKMDESEYD6RKGJSBZ4FG23FA", "").strip()
TMDB_API_KEY = os.getenv("4f153630f8d7e92d542dde3a38fbddf2", "").strip()

KEY = re.compile(
    r"(movie/[1-9]\d{0,11}|tv/[1-9]\d{0,11}/[1-9]\d{0,11}/[1-9]\d{0,11})"
)
VIDEO_EXTS = (".mp4", ".mkv", ".avi", ".mov", ".m4v", ".webm")


async def _get_tmdb_query(client: httpx.AsyncClient, key: str) -> str:
    """Converte 'movie/<id>' o 'tv/<id>/<s>/<e>' in una query di ricerca leggibile."""
    if not TMDB_API_KEY:
        raise HTTPException(500, "TMDB_API_KEY non configurata sul backend")

    parts = key.split("/")
    media_type = parts[0]
    tmdb_id = parts[1]

    # Prova prima titolo originale/inglese (più facile da trovare su The Pirate Bay)
    url = f"https://api.themoviedb.org/3/{media_type}/{tmdb_id}"
    resp = await client.get(url, params={"api_key": TMDB_API_KEY, "language": "en-US"})
    if resp.status_code != 200:
        resp = await client.get(url, params={"api_key": TMDB_API_KEY, "language": "it-IT"})
    if resp.status_code != 200:
        raise HTTPException(404, "Contenuto non trovato su TMDB")

    data = resp.json()
    if media_type == "movie":
        title = data.get("title") or data.get("original_title") or ""
        year = (data.get("release_date") or "")[:4]
        return f"{title} {year}".strip()

    show_title = data.get("name") or data.get("original_name") or ""
    season = int(parts[2])
    episode = int(parts[3])
    return f"{show_title} S{season:02d}E{episode:02d}".strip()


async def _search_jackett_magnet(client: httpx.AsyncClient, query: str) -> str:
    """Cerca su Jackett (indexer 'all' o specifico) e restituisce il primo magnet valido."""
    if not JACKETT_API_KEY:
        raise HTTPException(500, "JACKETT_API_KEY non configurata sul backend")

    torznab_url = f"{JACKETT_URL}/api/v2.0/indexers/all/results/torznab"
    resp = await client.get(
        torznab_url,
        params={"apikey": JACKETT_API_KEY, "q": query},
        timeout=25,
    )
    if resp.status_code != 200:
        raise HTTPException(502, f"Errore Jackett ({resp.status_code})")

    try:
        root = ET.fromstring(resp.text)
    except ET.ParseError:
        raise HTTPException(502, "Risposta Torznab non valida da Jackett")

    ns = {"torznab": "http://torznab.com/schemas/2015/feed"}
    best_magnet = None
    best_seeders = -1

    for item in root.findall("./channel/item"):
        magnet = None

        # Cerca magnet in enclosure o negli attributi torznab
        enclosure = item.find("enclosure")
        if enclosure is not None:
            enc_url = enclosure.attrib.get("url", "")
            if enc_url.startswith("magnet:"):
                magnet = enc_url

        if not magnet:
            for attr in item.findall("torznab:attr", ns):
                if attr.attrib.get("name") == "magneturl" and attr.attrib.get("value", "").startswith("magnet:"):
                    magnet = attr.attrib["value"]
                    break

        if not magnet:
            link_text = (item.findtext("link") or "").strip()
            if link_text.startswith("magnet:"):
                magnet = link_text

        if not magnet:
            continue

        seeders = 0
        for attr in item.findall("torznab:attr", ns):
            if attr.attrib.get("name") == "seeders":
                try:
                    seeders = int(attr.attrib.get("value", "0"))
                except ValueError:
                    seeders = 0
                break

        if seeders > best_seeders:
            best_seeders = seeders
            best_magnet = magnet

    if not best_magnet:
        raise HTTPException(404, "Nessun torrent con magnet trovato su Jackett")

    return best_magnet


async def _resolve_with_realdebrid(client: httpx.AsyncClient, magnet: str) -> str:
    """Invia il magnet a Real-Debrid e restituisce un link video diretto."""
    if not REALDEBRID_TOKEN:
        raise HTTPException(500, "REALDEBRID_TOKEN non configurato sul backend")

    headers = {"Authorization": f"Bearer {REALDEBRID_TOKEN}"}
    rd_base = "https://api.real-debrid.com/rest/1.0"

    # 1. Aggiunge il magnet
    add_resp = await client.post(
        f"{rd_base}/torrents/addMagnet",
        headers=headers,
        data={"magnet": magnet},
    )
    if add_resp.status_code not in (200, 201):
        raise HTTPException(502, f"Errore Real-Debrid addMagnet ({add_resp.status_code})")

    torrent_id = add_resp.json().get("id")
    if not torrent_id:
        raise HTTPException(502, "ID torrent mancante nella risposta Real-Debrid")

    # 2. Seleziona tutti i file
    sel_resp = await client.post(
        f"{rd_base}/torrents/selectFiles/{torrent_id}",
        headers=headers,
        data={"files": "all"},
    )
    if sel_resp.status_code not in (200, 204):
        raise HTTPException(502, f"Errore Real-Debrid selectFiles ({sel_resp.status_code})")

    # 3. Attende brevemente che Real-Debrid esponga i link (utile se già in cache)
    host_link = None
    for _ in range(5):
        info_resp = await client.get(
            f"{rd_base}/torrents/info/{torrent_id}",
            headers=headers,
        )
        if info_resp.status_code == 200:
            info = info_resp.json()
            links = info.get("links") or []
            files = info.get("files") or []
            if links:
                # Se ci sono più file, prova a prendere quello video più grande
                selected_files = [f for f in files if f.get("selected") == 1]
                video_idx = None
                max_bytes = -1
                for idx, f in enumerate(selected_files):
                    fname = (f.get("path") or "").lower()
                    fbytes = f.get("bytes") or 0
                    if fname.endswith(VIDEO_EXTS) and fbytes > max_bytes:
                        max_bytes = fbytes
                        video_idx = idx
                host_link = links[video_idx] if (video_idx is not None and video_idx < len(links)) else links[0]
                break
        await asyncio.sleep(1.5)

    if not host_link:
        raise HTTPException(404, "File non ancora pronto o non in cache su Real-Debrid")

    # 4. Sblocca il link diretto
    unr_resp = await client.post(
        f"{rd_base}/unrestrict/link",
        headers=headers,
        data={"link": host_link},
    )
    if unr_resp.status_code != 200:
        raise HTTPException(502, f"Errore Real-Debrid unrestrict ({unr_resp.status_code})")

    download_url = unr_resp.json().get("download")
    if not download_url:
        raise HTTPException(502, "Link video diretto non restituito da Real-Debrid")

    return download_url


def install_local_video_bridge(app, get_current_user):

    @app.get("/api/local-video/resolve/{key:path}")
    async def resolve(key: str, user=Depends(get_current_user)):
        if not KEY.fullmatch(key):
            raise HTTPException(400, "Identificativo non valido")

        async with httpx.AsyncClient(timeout=30) as client:
            query = await _get_tmdb_query(client, key)
            magnet = await _search_jackett_magnet(client, query)
            stream_url = await _resolve_with_realdebrid(client, magnet)

        return {
            "key": key,
            "query": query,
            "stream": stream_url,
            "streamUrl": stream_url,
        }

    @app.api_route(
        "/api/local-video/media/{path:path}",
        methods=["GET", "HEAD"]
    )
    async def media(path: str, request: Request):
        raise HTTPException(410, "Modalità file locali disattivata: lo stream viene fornito direttamente")
