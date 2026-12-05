"""Video YouTube per il pulsante «Guarda».

Ogni riga collega un titolo del catalogo (film, o episodio di una serie) a un video YouTube.
Se un titolo ha un video attivo, la scheda mostra «Guarda» e la pagina di riproduzione apre il
video nel player ufficiale di YouTube (youtube-nocookie.com): il file resta su YouTube, che ne
gestisce diritti, blocchi geografici e rimozioni.

Pensato per decine di migliaia di righe:
  - importazione in blocco da CSV (fino a 100.000 righe per volta), scritta a gruppi di 1000;
  - un indice unico per titolo: reimportare aggiorna senza creare doppioni;
  - la scheda e la pagina di riproduzione chiedono un solo titolo, con una lettura indicizzata
    e risposta memorizzabile dalla cache di Cloudflare.
Le rotte /api/admin/watch-videos sono riservate al superadmin (services/admin_permissions.py).
"""
import asyncio
import csv
import io
import re
from datetime import datetime, timezone
from typing import Optional

import httpx
from bson import ObjectId
from fastapi import Depends, HTTPException, Query
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field
from pymongo import UpdateOne

MAX_ROWS = 100_000
BATCH = 1000
_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
_URL_ID = re.compile(
    r"(?:youtube(?:-nocookie)?\.com/(?:watch\?(?:[^#]*&)?v=|embed/|shorts/|live/|v/)|youtu\.be/)([A-Za-z0-9_-]{11})"
)
_TYPES = {"movie": "movie", "film": "movie", "tv": "tv", "serie": "tv", "series": "tv", "serie tv": "tv"}
_HEADERS = {
    "tipo": "type", "type": "type", "media_type": "type",
    "tmdb_id": "tmdb_id", "tmdb": "tmdb_id", "id": "tmdb_id",
    "youtube": "youtube", "youtube_id": "youtube", "video": "youtube", "url": "youtube", "link": "youtube",
    "stagione": "season", "season": "season", "episodio": "episode", "episode": "episode",
    "titolo": "title", "title": "title",
}


def youtube_id(value: str) -> Optional[str]:
    """ID di 11 caratteri da un ID o da un link di YouTube (watch, youtu.be, embed, shorts, live)."""
    value = (value or "").strip()
    if _ID.match(value):
        return value
    match = _URL_ID.search(value)
    return match.group(1) if match else None


def parse_rows(text: str):
    """Righe valide e righe scartate (numero di riga e motivo) da un CSV con o senza intestazione.

    Colonne: tipo (movie/film o tv/serie), tmdb_id, youtube (ID o link), stagione ed episodio
    (solo per le serie), titolo (facoltativo, solo promemoria). Separatore virgola o punto e virgola.
    """
    sample = text[:4096]
    delimiter = ";" if sample.count(";") > sample.count(",") else ","
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    rows, errors, columns = [], [], None
    for number, cells in enumerate(reader, 1):
        cells = [c.strip() for c in cells]
        if not any(cells):
            continue
        if columns is None:
            names = [_HEADERS.get(c.lower()) for c in cells]
            if "tmdb_id" in names and "youtube" in names:
                columns = names
                continue
            columns = ["type", "tmdb_id", "youtube", "season", "episode", "title"]
        if len(rows) + len(errors) >= MAX_ROWS:
            errors.append((number, f"oltre il limite di {MAX_ROWS} righe per importazione"))
            break
        data = {name: cells[i] for i, name in enumerate(columns) if name and i < len(cells)}
        media_type = _TYPES.get(data.get("type", "").lower())
        if not media_type:
            errors.append((number, "tipo non valido (movie o tv)"))
            continue
        try:
            tmdb_id = int(data.get("tmdb_id", ""))
            assert 0 < tmdb_id < 10**9
        except (ValueError, AssertionError):
            errors.append((number, "tmdb_id non valido"))
            continue
        video = youtube_id(data.get("youtube", ""))
        if not video:
            errors.append((number, "video YouTube non riconosciuto"))
            continue
        season = episode = None
        if media_type == "tv":
            try:
                season, episode = int(data.get("season", "")), int(data.get("episode", ""))
                assert 0 <= season < 1000 and 0 < episode < 10000
            except (ValueError, AssertionError):
                errors.append((number, "per le serie servono stagione ed episodio"))
                continue
        rows.append({"media_type": media_type, "tmdb_id": tmdb_id, "season": season, "episode": episode,
                     "youtube_id": video, "title": (data.get("title") or "")[:200]})
    return rows, errors


def _key(row: dict) -> dict:
    return {"media_type": row["media_type"], "tmdb_id": row["tmdb_id"], "season": row["season"], "episode": row["episode"]}


class ImportIn(BaseModel):
    csv: str = Field(min_length=1, max_length=12_000_000)


class VideoPatch(BaseModel):
    enabled: Optional[bool] = None
    youtube: Optional[str] = Field(default=None, max_length=300)


class VideoIn(BaseModel):
    media_type: str = Field(pattern="^(movie|tv)$")
    tmdb_id: int = Field(gt=0, lt=10**9)
    season: Optional[int] = Field(default=None, ge=0, lt=1000)
    episode: Optional[int] = Field(default=None, gt=0, lt=10000)
    youtube: str = Field(min_length=11, max_length=300)
    title: str = Field(default="", max_length=200)


def _row_out(doc: dict) -> dict:
    out = {k: doc.get(k) for k in ("media_type", "tmdb_id", "season", "episode", "youtube_id", "title", "enabled", "check")}
    out["id"] = str(doc["_id"])
    for key in ("created_at", "updated_at", "checked_at"):
        value = doc.get(key)
        out[key] = value.isoformat() if hasattr(value, "isoformat") else value
    return out


async def check_embeddable(client: httpx.AsyncClient, video: str) -> str:
    """Stato del video secondo l'oEmbed ufficiale di YouTube: ok, non incorporabile o non trovato."""
    try:
        res = await client.get("https://www.youtube.com/oembed",
                               params={"url": f"https://www.youtube.com/watch?v={video}", "format": "json"})
    except httpx.HTTPError:
        return "non verificato"
    if res.status_code == 200:
        return "ok"
    if res.status_code in (401, 403):
        return "non incorporabile"
    if res.status_code in (400, 404):
        return "non trovato"
    return "non verificato"


def register_watch_videos(app, core) -> None:
    col = core.db["watch_videos"]
    try:
        col.create_index([("media_type", 1), ("tmdb_id", 1), ("season", 1), ("episode", 1)], unique=True, name="titolo")
        col.create_index([("updated_at", -1)])
        col.create_index([("youtube_id", 1)])
    except Exception:
        pass
    admin = core.get_current_admin

    def _public(media_type: str, tmdb_id: int, season=None, episode=None):
        doc = col.find_one({"media_type": media_type, "tmdb_id": tmdb_id, "season": season, "episode": episode,
                            "enabled": True}, {"_id": 0, "youtube_id": 1})
        headers = {"Cache-Control": "public, max-age=300"}
        if not doc:
            return JSONResponse({"found": False}, status_code=404, headers=headers)
        return JSONResponse({"found": True, "provider": "youtube", "youtube_id": doc["youtube_id"]}, headers=headers)

    @app.get("/api/public/watch-video/movie/{tmdb_id}")
    def public_movie(tmdb_id: int):
        return _public("movie", tmdb_id)

    @app.get("/api/public/watch-video/tv/{tmdb_id}")
    def public_series(tmdb_id: int):
        """Per la scheda di una serie: c'è almeno un episodio da guardare? Restituisce il primo."""
        doc = col.find_one({"media_type": "tv", "tmdb_id": tmdb_id, "enabled": True}, {"_id": 0, "season": 1, "episode": 1},
                           sort=[("season", 1), ("episode", 1)])
        headers = {"Cache-Control": "public, max-age=300"}
        if not doc:
            return JSONResponse({"found": False}, status_code=404, headers=headers)
        return JSONResponse({"found": True, "season": doc["season"], "episode": doc["episode"]}, headers=headers)

    @app.get("/api/public/watch-video/tv/{tmdb_id}/{season}/{episode}")
    def public_episode(tmdb_id: int, season: int, episode: int):
        return _public("tv", tmdb_id, season, episode)

    @app.post("/api/admin/watch-videos/import")
    async def admin_import(data: ImportIn, user=Depends(admin)):
        rows, errors = parse_rows(data.csv)
        now = datetime.now(timezone.utc)
        created = updated = unchanged = 0
        by_key = {}
        for row in rows:  # l'ultima riga vince se lo stesso titolo compare più volte
            by_key[tuple(_key(row).values())] = row
        unique_rows = list(by_key.values())

        def write(batch):
            ops = [UpdateOne(_key(r), {"$set": {"youtube_id": r["youtube_id"], "title": r["title"], "enabled": True, "updated_at": now},
                                       "$setOnInsert": {"created_at": now, "check": None}}, upsert=True) for r in batch]
            return col.bulk_write(ops, ordered=False)

        for start in range(0, len(unique_rows), BATCH):
            result = await asyncio.to_thread(write, unique_rows[start:start + BATCH])
            created += result.upserted_count
            updated += result.modified_count
            unchanged += result.matched_count - result.modified_count
        try:
            core.log_admin_action("watch_videos_import", None, {"righe": len(rows), "nuove": created, "aggiornate": updated, "scartate": len(errors)})
        except Exception:
            pass
        return {
            "rows": len(rows) + len(errors), "valid": len(rows), "duplicates": len(rows) - len(unique_rows),
            "created": created, "updated": updated, "unchanged": unchanged, "invalid": len(errors),
            "errors": [{"line": n, "reason": r} for n, r in errors[:100]],
        }

    @app.get("/api/admin/watch-videos")
    def admin_list(q: str = Query("", max_length=100), media_type: str = Query("", pattern="^(|movie|tv)$"),
                   status: str = Query("", pattern="^(|enabled|disabled|problem)$"),
                   page: int = Query(1, ge=1, le=100_000), _user=Depends(admin)):
        query: dict = {}
        if media_type:
            query["media_type"] = media_type
        if status == "enabled":
            query["enabled"] = True
        elif status == "disabled":
            query["enabled"] = False
        elif status == "problem":
            query["check"] = {"$in": ["non incorporabile", "non trovato"]}
        q = q.strip()
        if q.isdigit():
            query["tmdb_id"] = int(q)
        elif q:
            video = youtube_id(q)
            query["$or"] = [{"youtube_id": video}] if video else [{"title": {"$regex": re.escape(q), "$options": "i"}}]
        per_page = 50
        total = col.count_documents(query)
        docs = col.find(query).sort([("updated_at", -1), ("_id", -1)]).skip((page - 1) * per_page).limit(per_page)
        return {"items": [_row_out(d) for d in docs], "total": total, "page": page, "pages": max(1, -(-total // per_page)),
                "summary": {"all": col.estimated_document_count(), "enabled": col.count_documents({"enabled": True})}}

    @app.post("/api/admin/watch-videos")
    def admin_add(data: VideoIn, user=Depends(admin)):
        rows, errors = parse_rows(f"{data.media_type},{data.tmdb_id},{data.youtube},{'' if data.season is None else data.season},"
                                  f"{'' if data.episode is None else data.episode},\"{data.title.replace(chr(34), '')}\"")
        if errors:
            raise HTTPException(status_code=422, detail=errors[0][1])
        row, now = rows[0], datetime.now(timezone.utc)
        col.update_one(_key(row), {"$set": {"youtube_id": row["youtube_id"], "title": row["title"], "enabled": True, "updated_at": now},
                                   "$setOnInsert": {"created_at": now, "check": None}}, upsert=True)
        return _row_out(col.find_one(_key(row)))

    def _oid(value: str):
        try:
            return ObjectId(value)
        except Exception:
            raise HTTPException(status_code=404, detail="Video non trovato")

    @app.patch("/api/admin/watch-videos/{video_id}")
    def admin_patch(video_id: str, data: VideoPatch, _user=Depends(admin)):
        changes: dict = {"updated_at": datetime.now(timezone.utc)}
        if data.enabled is not None:
            changes["enabled"] = data.enabled
        if data.youtube is not None:
            video = youtube_id(data.youtube)
            if not video:
                raise HTTPException(status_code=422, detail="Video YouTube non riconosciuto")
            changes.update({"youtube_id": video, "check": None})
        doc = col.find_one_and_update({"_id": _oid(video_id)}, {"$set": changes}, return_document=True)
        if not doc:
            raise HTTPException(status_code=404, detail="Video non trovato")
        return _row_out(doc)

    @app.delete("/api/admin/watch-videos/{video_id}")
    def admin_delete(video_id: str, _user=Depends(admin)):
        if col.delete_one({"_id": _oid(video_id)}).deleted_count == 0:
            raise HTTPException(status_code=404, detail="Video non trovato")
        return {"deleted": True}

    class CheckIn(BaseModel):
        ids: list = Field(min_length=1, max_length=50)

    @app.post("/api/admin/watch-videos/check")
    async def admin_check(data: CheckIn, _user=Depends(admin)):
        """Verifica con l'oEmbed di YouTube (fino a 50 video per volta) che i video esistano e si possano incorporare."""
        docs = list(col.find({"_id": {"$in": [_oid(str(i)) for i in data.ids]}}))
        sem = asyncio.Semaphore(5)
        async with httpx.AsyncClient(timeout=10, follow_redirects=True) as client:
            async def one(doc):
                async with sem:
                    return doc, await check_embeddable(client, doc["youtube_id"])
            results = await asyncio.gather(*(one(d) for d in docs))
        now = datetime.now(timezone.utc)
        for doc, state in results:
            col.update_one({"_id": doc["_id"]}, {"$set": {"check": state, "checked_at": now}})
        return {"results": {str(doc["_id"]): state for doc, state in results}}

    @app.get("/api/admin/watch-videos/export.csv")
    def admin_export(_user=Depends(admin)):
        out = io.StringIO()
        writer = csv.writer(out)
        writer.writerow(["tipo", "tmdb_id", "youtube", "stagione", "episodio", "titolo", "attivo"])
        for d in col.find({}, {"_id": 0}).sort([("media_type", 1), ("tmdb_id", 1), ("season", 1), ("episode", 1)]):
            writer.writerow([d["media_type"], d["tmdb_id"], d["youtube_id"], "" if d.get("season") is None else d["season"],
                             "" if d.get("episode") is None else d["episode"], d.get("title", ""), "sì" if d.get("enabled") else "no"])
        return Response(out.getvalue(), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": 'attachment; filename="video-guarda.csv"', "Cache-Control": "no-store"})
