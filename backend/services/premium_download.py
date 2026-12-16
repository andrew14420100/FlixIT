"""Download fisico Premium: file MP4/originale Bunny, mai link HLS.

Flusso (il browser non vede mai l'URL Bunny, niente da copiare):
1. ``POST /api/premium/download/{media_type}/{tmdb_id}`` con Bearer token:
   verifica login, piano (Pro 1080p, Unlimited/admin 4K), accesso anticipato
   e che su Bunny esista davvero un ``play_<altezza>p.mp4`` (o ``original``
   per il 4K) entro il tetto del piano. Restituisce solo un percorso
   backend con token firmato, monouso e breve (5 minuti per iniziare).
2. Il frontend fa ``a.click()`` su quel percorso: Chrome scarica da solo.
3. ``GET /api/premium/download/file/{token}`` ricontrolla diritti e sorgente,
   consuma il token (atomico) e fa lo streaming del file da Bunny con
   ``Content-Disposition: attachment`` e supporto Range: le richieste di
   ripresa dello stesso download restano valide per qualche ora, un secondo
   download da zero con lo stesso token è rifiutato (410). Niente blob in
   memoria: i file da diversi GB passano a blocchi.

Se nessun MP4/originale risponde (MP4 Fallback/Keep Original spenti o video
non ri-codificato) il POST risponde 503 con i passi da fare in Bunny:
non si ripiega mai sulla playlist .m3u8.
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx
from fastapi import HTTPException, Request
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel

from services import devices as rules
from services import entitlements as ent

logger = logging.getLogger("premium_download")

_http: Optional[httpx.AsyncClient] = None
_PASS_HEADERS = ("content-length", "content-range", "accept-ranges",
                 "last-modified", "etag")
_GONE_MESSAGE = ("Questo link di download è scaduto o è già stato usato. "
                 "Premi di nuovo «Scarica» per avviarne uno nuovo.")


def _client() -> httpx.AsyncClient:
    global _http
    if _http is None:
        # read = attesa massima tra un blocco e l'altro, non durata totale:
        # un file da GB su linea lenta non viene tagliato a metà.
        _http = httpx.AsyncClient(
            timeout=httpx.Timeout(20.0, read=120.0), follow_redirects=True,
            limits=httpx.Limits(max_connections=50))
    return _http


def _site_origin() -> str:
    return os.environ.get("FLIXIT_SITE_ORIGIN", "https://doveguardarlo.eu").rstrip("/")


def _now() -> datetime:
    return datetime.now(timezone.utc)


class DownloadIn(BaseModel):
    season: Optional[int] = None
    episode: Optional[int] = None


def register_download(router, db, source_rows) -> None:
    """Registra POST (emissione token) e GET file (streaming) sul router.

    ``source_rows(media_type, tmdb_id, season, episode)`` è la stessa
    funzione usata per le sorgenti del player: solo titoli abilitati.
    """
    tokens = db["premium_download_tokens"]
    try:
        tokens.create_index("jti", unique=True)
        # Pulizia automatica dei token scaduti (inizio + finestra di ripresa).
        tokens.create_index("purge_at", expireAfterSeconds=0)
    except Exception:
        pass

    @router.post("/api/premium/download/{media_type}/{tmdb_id}")
    async def premium_download(media_type: str, tmdb_id: int, data: DownloadIn,
                               request: Request):
        if media_type not in ("movie", "tv"):
            raise HTTPException(status_code=404, detail="Titolo non trovato")
        user = ent.optional_user(db, request)
        if not user:
            raise HTTPException(status_code=401, detail={
                "code": "login_required",
                "message": "Accedi per scaricare: il download è incluso in Pro e Unlimited.",
                "upsell_url": "/premium"})
        plans = db["premium_plans"]
        if not rules.download_allowed(user, plans):
            raise HTTPException(status_code=403, detail={
                "code": "download_plan_required",
                "message": "Il download è incluso in Pro (fino a 1080p) e Unlimited (fino a 4K).",
                "required_plan": "pro", "upsell_url": "/premium"})
        season = data.season if media_type == "tv" else None
        episode = data.episode if media_type == "tv" else None
        if media_type == "tv" and (not season or not episode):
            raise HTTPException(status_code=422, detail="Indica stagione ed episodio")
        rows = [r for r in source_rows(media_type, tmdb_id, season, episode)
                if ent.bunny_video_ref(r.get("hls_url") or "")]
        if not rows:
            raise HTTPException(status_code=404, detail={
                "code": "download_unavailable",
                "message": "Download non disponibile per questo titolo: "
                           "è disponibile solo in streaming."})
        early = ent.early_state_for_rows(
            rows, user, plans, since=ent.resolve_early_since(db))
        if early and early["locked"]:
            raise HTTPException(status_code=403, detail={
                "code": "early_access",
                "message": "Novità subito, prime 24 ore solo per Unlimited: "
                           "per il tuo piano novità dopo 24 ore.",
                "available_at": early["available_at"],
                "required_plan": "unlimited", "upsell_url": "/premium"})
        cap = rules.download_cap(user, plans)  # None = admin esente
        # Candidati da tutte le sorgenti Bunny del titolo (max 3), dal
        # migliore in giù entro il tetto: solo play_*.mp4 e original.
        candidates, seen = [], set()
        for row_index, row in enumerate(rows[:3]):
            host, guid = ent.bunny_video_ref(row["hls_url"])
            for candidate in ent.download_candidates(row["hls_url"], cap):
                if candidate["url"] in seen:
                    continue
                seen.add(candidate["url"])
                candidates.append({**candidate, "host": host, "guid": guid,
                                   "title": row.get("title"), "_row": row_index})
        candidates.sort(key=lambda c: (-c["height"],
                                       0 if c["kind"] == "mp4" else 1, c["_row"]))

        async def probe(candidate):
            url, _expires = ent.maybe_sign_bunny_url(candidate["url"])
            try:
                async with _client().stream(
                        "GET", url,
                        headers={"Range": "bytes=0-0",
                                 "Referer": _site_origin() + "/",
                                 "Accept-Encoding": "identity"},
                        timeout=10) as response:
                    total = None
                    match = re.search(r"/(\d+)$",
                                      response.headers.get("content-range") or "")
                    if match:
                        total = int(match.group(1))
                    return (candidate, response.status_code,
                            str(response.headers.get("content-type") or ""), total)
            except Exception:
                return candidate, 0, "", None

        results = await asyncio.gather(*(probe(c) for c in candidates))
        for candidate, status, content_type, total in results:
            if status in (200, 206) and ent.is_downloadable_content_type(content_type):
                filename = ent.download_filename(
                    candidate["title"], season, episode, candidate["label"],
                    ent.download_extension(candidate["kind"], content_type))
                now = _now()
                expires_at = now + timedelta(seconds=ent.download_token_ttl_seconds())
                jti = uuid.uuid4().hex
                try:
                    tokens.insert_one({
                        "jti": jti,
                        "user_id": str(user.get("id") or ""),
                        "media_type": media_type, "tmdb_id": int(tmdb_id),
                        "season": season, "episode": episode,
                        "host": candidate["host"], "guid": candidate["guid"],
                        "kind": candidate["kind"], "height": candidate["height"],
                        "filename": filename, "content_type": content_type,
                        "created_at": now, "expires_at": expires_at,
                        "used_at": None, "resume_until": None,
                        "purge_at": expires_at + timedelta(
                            seconds=ent.download_resume_seconds()),
                    })
                except Exception:
                    logger.warning("token download non salvato tmdb=%s", tmdb_id)
                    raise HTTPException(status_code=503, detail={
                        "code": "download_unavailable",
                        "message": "Download non disponibile in questo momento. "
                                   "Riprova tra poco."})
                token = ent.issue_download_token(jti, user.get("id") or "", expires_at)
                return {
                    # Solo il percorso backend: nessun URL Bunny/HLS al browser.
                    "download_url": ent.DOWNLOAD_FILE_PATH_PREFIX + token,
                    "filename": filename,
                    "quality_label": candidate["label"],
                    "height": candidate["height"],
                    "kind": candidate["kind"],
                    "size_bytes": total,
                    "expires_at": expires_at.isoformat(),
                }
        logger.warning(
            "download Bunny non pronto tmdb=%s %s S%sE%s stati=%s",
            tmdb_id, media_type, season, episode,
            [(c["label"], st) for c, st, _ct, _t in results])
        if results and all(status == 0 or status >= 500
                           for _c, status, _ct, _t in results):
            raise HTTPException(status_code=502, detail={
                "code": "download_upstream_unavailable",
                "message": "Il server dei file non risponde in questo momento. "
                           "Riprova tra qualche minuto."})
        raise HTTPException(status_code=503, detail={
            "code": "download_not_ready",
            "message": ent.DOWNLOAD_NOT_READY_MESSAGE,
            "admin_steps": [
                "Bunny Stream > libreria > attiva «Enable MP4 Fallback»",
                "Attiva anche «Keep Original Files» (serve per il 4K originale)",
                "Ri-codifica (re-encode) i video già caricati",
            ]})

    @router.api_route("/api/premium/download/file/{token}", methods=["GET", "HEAD"])
    async def premium_download_file(token: str, request: Request):
        payload = ent.verify_download_token(token)
        record = tokens.find_one({"jti": payload["jti"]}, {"_id": 0}) if payload else None
        if not record or str(payload.get("sub") or "") != str(record.get("user_id") or ""):
            raise HTTPException(status_code=410, detail={
                "code": "download_link_expired", "message": _GONE_MESSAGE})
        now = _now()
        start = ent.range_start(request.headers.get("range") or "")
        continuation = start is not None and start != 0
        used_at = ent.parse_dt(record.get("used_at"))
        if used_at:
            # Monouso: dopo l'inizio valgono solo le riprese Range dello
            # stesso download, entro la finestra di ripresa.
            if not continuation or now > (ent.parse_dt(record.get("resume_until")) or now):
                raise HTTPException(status_code=410, detail={
                    "code": "download_link_expired", "message": _GONE_MESSAGE})
        elif now > (ent.parse_dt(record.get("expires_at")) or now):
            raise HTTPException(status_code=410, detail={
                "code": "download_link_expired", "message": _GONE_MESSAGE})

        # Diritti ricontrollati al momento del download vero, non solo al click.
        plans = db["premium_plans"]
        user = db["users"].find_one({"id": record.get("user_id")},
                                    {"_id": 0, "password": 0})
        cap = rules.download_cap(user, plans) if user else None
        if (not user or not rules.download_allowed(user, plans)
                or (not rules.is_exempt(user)
                    and (cap is None or int(record.get("height") or 0) > cap))):
            raise HTTPException(status_code=403, detail={
                "code": "download_plan_required",
                "message": "Il download è incluso in Pro (fino a 1080p) e Unlimited (fino a 4K).",
                "required_plan": "pro", "upsell_url": "/premium"})
        rows = [r for r in source_rows(record["media_type"], record["tmdb_id"],
                                       record.get("season"), record.get("episode"))
                if ent.bunny_video_ref(r.get("hls_url") or "")]
        if not any(ent.bunny_video_ref(r["hls_url"])[1] == record.get("guid")
                   for r in rows):
            raise HTTPException(status_code=410, detail={
                "code": "download_link_expired", "message": _GONE_MESSAGE})
        early = ent.early_state_for_rows(
            rows, user, plans, since=ent.resolve_early_since(db))
        if early and early["locked"]:
            raise HTTPException(status_code=403, detail={
                "code": "early_access",
                "message": "Novità subito, prime 24 ore solo per Unlimited: "
                           "per il tuo piano novità dopo 24 ore.",
                "available_at": early["available_at"],
                "required_plan": "unlimited", "upsell_url": "/premium"})

        upstream_url = ent.bunny_file_url(record.get("host"), record.get("guid"),
                                          record.get("kind"), record.get("height"))
        if not upstream_url:
            raise HTTPException(status_code=410, detail={
                "code": "download_link_expired", "message": _GONE_MESSAGE})
        signed_url, _expires = ent.maybe_sign_bunny_url(upstream_url)

        claimed_at = None
        if request.method == "GET" and not used_at:
            claimed_at = now
            claimed = tokens.find_one_and_update(
                {"jti": record["jti"], "used_at": None},
                {"$set": {"used_at": claimed_at,
                          "resume_until": claimed_at + timedelta(
                              seconds=ent.download_resume_seconds())}},
                return_document=True)
            if not claimed:
                raise HTTPException(status_code=410, detail={
                    "code": "download_link_expired", "message": _GONE_MESSAGE})

        def unclaim():
            # Bunny non ha consegnato il file: il token torna utilizzabile
            # finché non scade, così basta ripremere Scarica.
            if claimed_at is not None:
                try:
                    tokens.update_one(
                        {"jti": record["jti"], "used_at": claimed_at},
                        {"$set": {"used_at": None, "resume_until": None}})
                except Exception:
                    pass

        headers = {"Referer": _site_origin() + "/",
                   "Accept-Encoding": "identity"}
        if request.headers.get("range"):
            headers["Range"] = request.headers["range"]
        client = _client()
        upstream_request = client.build_request(request.method, signed_url,
                                                headers=headers)
        try:
            upstream = await client.send(upstream_request, stream=True)
        except httpx.HTTPError as exc:
            unclaim()
            logger.warning("download Bunny non raggiungibile (%s)",
                           exc.__class__.__name__)
            raise HTTPException(status_code=502, detail={
                "code": "download_upstream_unavailable",
                "message": "Il server dei file non risponde in questo momento. "
                           "Riprova tra qualche minuto."})
        content_type = str(upstream.headers.get("content-type") or "")
        if upstream.status_code == 416:
            out = {"Content-Disposition": ent.content_disposition(record["filename"]),
                   "Cache-Control": "private, no-store",
                   "Accept-Ranges": "bytes"}
            if upstream.headers.get("content-range"):
                out["Content-Range"] = upstream.headers["content-range"]
            await upstream.aclose()
            return Response(status_code=416, headers=out)
        if (upstream.status_code not in (200, 206)
                or not ent.is_downloadable_content_type(content_type)):
            status = upstream.status_code
            await upstream.aclose()
            unclaim()
            logger.warning("download Bunny rifiutato tmdb=%s stato=%s tipo=%s",
                           record.get("tmdb_id"), status, content_type[:60])
            raise HTTPException(status_code=502, detail={
                "code": "download_not_ready",
                "message": ent.DOWNLOAD_NOT_READY_MESSAGE})

        out_headers = {k.lower(): v for k, v in upstream.headers.items()
                       if k.lower() in _PASS_HEADERS}
        accept_ranges = out_headers.pop("accept-ranges", None) or "bytes"
        encoding = str(upstream.headers.get("content-encoding") or "identity").lower()
        if encoding != "identity":
            # aiter_bytes decodifica: la lunghezza originale non vale più.
            out_headers.pop("content-length", None)
        out_headers.update({
            "Content-Disposition": ent.content_disposition(record["filename"]),
            "Content-Type": content_type or record.get("content_type")
                            or "application/octet-stream",
            "Accept-Ranges": accept_ranges,
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
        })

        async def body():
            try:
                async for chunk in upstream.aiter_bytes(256 * 1024):
                    yield chunk
            except httpx.HTTPError as exc:
                # A risposta iniziata lo stato non si può più cambiare: si
                # chiude il flusso e Chrome riprende con una richiesta Range.
                logger.warning("download interrotto (%s)", exc.__class__.__name__)
            finally:
                await upstream.aclose()

        if request.method == "HEAD":
            await upstream.aclose()
            return Response(status_code=upstream.status_code, headers=out_headers)
        return StreamingResponse(body(), status_code=upstream.status_code,
                                 headers=out_headers)
