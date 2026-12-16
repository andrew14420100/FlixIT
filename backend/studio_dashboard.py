"""Administrative chunk uploads and authenticated local-video catalogue."""
import asyncio
import json
import os
import re
import shutil
import time
import uuid
from pathlib import Path

from fastapi import Depends, HTTPException, Request
from pydantic import BaseModel, Field

BASE = Path(os.environ.get("STUDIO_DATA_DIR") or Path(__file__).resolve().parents[1] / "local-video")
INBOX, MEDIA, JOBS = BASE / "inbox", BASE / "media", BASE / "studio-jobs"
# L'importatore (local-video/importer.py) scrive un battito a ogni ciclo (JOBS/.importer-heartbeat)
# e l'esito di ogni contenuto (BASE/studio-status/<chiave>.json).
IMPORTER_STALE = 180          # secondi senza battito: importatore considerato fermo
UPLOAD_IDLE = 10 * 60         # secondi senza blocchi ricevuti: caricamento considerato interrotto
CHUNK = 16 * 1024**2
MAX_SIZE = 20 * 1024**3
RESERVE = 1024**3
NUMBER = r"[1-9][0-9]{0,11}"
KEY = re.compile(rf"(movie/{NUMBER}|tv/{NUMBER}/{NUMBER}/{NUMBER})")
JOB_ID = re.compile(r"[a-f0-9]{32}")
LOCK = asyncio.Lock()


class UploadStart(BaseModel):
    filename: str = Field(min_length=1, max_length=180)
    size: int = Field(gt=0, le=MAX_SIZE)
    authorized: bool = False


def fail(status, message):
    raise HTTPException(status_code=status, detail=message)


def read_job(job_id):
    if not JOB_ID.fullmatch(job_id):
        fail(404, "Caricamento non trovato")
    try:
        return json.loads((JOBS / f"{job_id}.json").read_text())
    except (OSError, ValueError):
        fail(404, "Caricamento non trovato")


def store_job(job):
    file = JOBS / (job["id"] + ".json")
    temp = file.with_suffix(".tmp")
    temp.write_text(json.dumps(job, ensure_ascii=False), encoding="utf-8")
    temp.replace(file)


def jobs():
    for file in JOBS.glob("*.json"):
        try:
            yield json.loads(file.read_text())
        except (OSError, ValueError):
            continue


def library_file(key):
    if not KEY.fullmatch(key):
        return None
    file = MEDIA / (key + ".mp4")
    if not file.is_file() or not file.resolve().is_relative_to(MEDIA.resolve()):
        return None
    return file


def metadata(key):
    file = library_file(key)
    if not file:
        return None
    meta = file.with_suffix(".json")
    try:
        if meta.stat().st_mtime_ns < file.stat().st_mtime_ns:
            return None
        data = json.loads(meta.read_text())
        if int(data.get("width", 0)) <= 0 or int(data.get("height", 0)) <= 0:
            return None
        return data
    except (OSError, ValueError, TypeError):
        return None


def offset(job):
    part = JOBS / (job["id"] + ".part")
    return part.stat().st_size if part.exists() else 0


def importer_alive():
    try:
        return time.time() - (JOBS / ".importer-heartbeat").stat().st_mtime < IMPORTER_STALE
    except OSError:
        return False


def outcome_file(key):
    return BASE / "studio-status" / (key.replace("/", "_") + ".json")


def importer_outcome(key):
    try:
        return json.loads(outcome_file(key).read_text())
    except (OSError, ValueError):
        return None


def storage_persistent():
    """Su Render (piano gratuito) il disco del servizio si azzera a ogni riavvio o pubblicazione."""
    if os.environ.get("STUDIO_DATA_DIR"):
        return True
    return not os.environ.get("RENDER")


def job_status(job):
    """Stato veritiero di un caricamento: il completamento del trasferimento non significa video pronto."""
    out = {**job}
    if job["state"] == "uploading":
        at = offset(job)
        part = JOBS / (job["id"] + ".part")
        last = part.stat().st_mtime if part.exists() else job.get("created", 0)
        out.update(offset=at, state="interrupted" if time.time() - last > UPLOAD_IDLE else "uploading",
                   last_activity=last)
        return out
    out["offset"] = job["size"]
    if metadata(job["key"]):
        out["state"] = "ready"
        return out
    outcome = importer_outcome(job["key"]) or {}
    if outcome.get("state") == "failed":
        out.update(state="failed", reason=outcome.get("reason") or "Elaborazione non riuscita")
    elif outcome.get("state") in ("analyzing", "converting", "verifying"):
        out["state"] = outcome["state"]
    elif not importer_alive():
        out.update(state="queued", blocked=True,
                   reason="L'importatore non è attivo: il file resta in coda finché non viene avviato")
    else:
        out["state"] = "queued"
    return out


def norm(text):
    return " ".join(re.findall(r"\w+", str(text or "").casefold()))


# Tag tipici dei nomi "release" (es. "Buen Camino 2025 2160p NF WEB-DL DD 5 1
# H 265-playWEB"): da qui in poi non è più titolo. Confronto su token ripuliti.
RELEASE_TAGS = {
    # qualità / risoluzione
    "2160p", "1440p", "1080p", "720p", "576p", "480p", "360p",
    "m2160p", "m1440p", "m1080p", "m720p", "4k", "8k", "2k", "uhd", "fhd",
    # sorgente / piattaforma
    "webdl", "webrip", "bluray", "brrip", "bdrip", "hdrip", "dvdrip",
    "dvdscr", "hdtv", "pdtv", "remux", "nf", "amzn", "dsnp", "hmax",
    "atvp", "pcok", "hulu", "stan", "crave",
    # codec video / audio
    "x264", "x265", "h264", "h265", "hevc", "avc", "xvid", "divx", "av1",
    "10bit", "8bit", "dd51", "dd71", "dd20", "dts", "dtshd", "truehd",
    "atmos", "aac", "ac3", "eac3", "mp3", "flac", "opus",
    # extra
    "hdr", "hdr10", "dv", "dolby", "proper", "repack", "extended",
    "unrated", "theatrical", "limited", "internal", "retail", "multi",
    "dubbed", "subbed", "ita", "eng",
}
_RELEASE_SUBS = (
    (r"\bWEB[ ._-]?DL\b", " WEBDL "),
    (r"\bBlu[ ._-]?Ray\b", " BLURAY "),
    (r"\bH[ .]?26([45])\b", r" H26\1 "),
    (r"\bDD[ .]?([57])[ .]1\b", r" DD\g<1>1 "),
    (r"\bDD[ .]?2[ .]0\b", " DD20 "),
    (r"\bDTS[ ._-]?HD\b", " DTSHD "),
    (r"\[[^\]]*\]", " "),          # [m1440p], [2K], [ID221], [9]...
    (r"\([^)]*\)", " "),           # gruppi tra parentesi non-anno
)


def _release_tokens(segment):
    text = str(segment or "")
    for pattern, replacement in _RELEASE_SUBS:
        text = re.sub(pattern, replacement, text, flags=re.I)
    return [token.strip(" ._-") for token in re.split(r"[\s._]+", text)
            if token.strip(" ._-")]


def parse_release_name(segment, *, before_episode=False):
    """(titolo, anno|None) da un nome file stile release.

    L'anno nudo (es. "Buen Camino 2025 2160p...") vale come anno di uscita
    solo se è plausibile e seguito da un tag release (o subito prima del
    marcatore episodio): così titoli come "1917", "Blade Runner 2049" e
    "2001 Odissea nello spazio" non vengono troncati. L'anno tra parentesi
    è gestito dal chiamante e ha precedenza.
    """
    tokens = _release_tokens(segment)
    max_year = time.localtime().tm_year + 2
    title, year = [], None
    for index, token in enumerate(tokens):
        lowered = token.casefold().strip("-")
        if lowered in RELEASE_TAGS:
            break
        # Suffissi di copia/parte e ID interni non-TMDB (es. "[ID20489]_t1",
        # "_part1", "CD2"): non sono titolo. Solo dopo un titolo già iniziato,
        # così titoli che iniziano con sigle simili non vengono troncati.
        if title and (re.fullmatch(r"(?:t|pt|part|cd|disc|disk|dvd)\d{1,2}|id\d+", lowered)
                      or (lowered in {"part", "pt", "cd", "disc", "disk"}
                          and index + 1 < len(tokens) and tokens[index + 1].isdigit())):
            break
        if (index > 0 and re.fullmatch(r"(?:19|20)\d{2}", token)
                and int(token) <= max_year):
            following = [t.casefold().strip("-") for t in tokens[index + 1:]]
            if any(t in RELEASE_TAGS for t in following) or (
                    before_episode and index == len(tokens) - 1):
                year = token
                break
        title.append(token)
    return " ".join(title).strip(" ._-"), year


async def identify_target(fetch_tmdb, stem):
    episode = (re.search(r"S(\d+)E(\d+)", stem, re.I)
               or re.search(r"\[s(\d+)\]\s*\[e(\d+)\]", stem, re.I))
    kind = "tv" if episode else "movie"
    season, ep = map(int, episode.groups()) if episode else (0, 0)
    if episode and (season < 1 or ep < 1):
        fail(400, "Stagione o episodio non valido")
    explicit = re.search(r"\[tmdb-(" + NUMBER + r")\]", stem, re.I)
    if explicit:
        media_id = int(explicit.group(1))
    else:
        paren_year = re.search(r"\((\d{4})\)", stem)
        cut = min([m.start() for m in (episode, paren_year) if m], default=len(stem))
        title, bare_year = parse_release_name(stem[:cut], before_episode=bool(episode))
        year = paren_year.group(1) if paren_year else bare_year
        if not title:
            fail(422, "Titolo non riconosciuto: aggiungere [tmdb-ID]")
        async def exact_matches(year_value):
            """Risultati con titolo esattamente uguale, verificati su tutte le pagine (max 5)."""
            q = {"query": title, "include_adult": "false"}
            if year_value:
                q["first_air_date_year" if episode else "primary_release_year"] = year_value
            data = await fetch_tmdb(f"/search/{kind}", q) or {}
            pages = data.get("total_pages", 0) or 0
            found = {}
            for page in range(1, min(pages, 5) + 1):
                if page > 1:
                    data = await fetch_tmdb(f"/search/{kind}", {**q, "page": str(page)}) or {}
                for x in data.get("results", []):
                    if norm(title) in {norm(x.get(f)) for f in
                                       ("title", "original_title", "name", "original_name")}:
                        found[x.get("id")] = x
            return pages, list(found.values())

        pages, found = await exact_matches(year)
        if year and not found:
            # Anno nel nome sbagliato (es. "Avengers - Endgame (2026)"): riprova
            # senza anno, accettando solo un titolo esatto unico su TMDB. Se con
            # l'anno ci sono già più titoli esatti è ambiguità vera: niente retry.
            pages, found = await exact_matches(None)
        if len(found) != 1 or pages > 5:
            fail(422, "Corrispondenza TMDB ambigua o assente: aggiungere [tmdb-ID] al nome")
        media_id = int(found[0]["id"])
    details = await fetch_tmdb(f"/{kind}/{media_id}")
    if not details or int(details.get("id", 0)) != media_id:
        fail(422, "Identificativo TMDB non verificato")
    if episode:
        detail_ep = await fetch_tmdb(f"/tv/{media_id}/season/{season}/episode/{ep}")
        if not detail_ep or detail_ep.get("episode_number") != ep:
            fail(422, "Episodio TMDB non trovato")
    key = f"tv/{media_id}/{season}/{ep}" if episode else f"movie/{media_id}"
    if not KEY.fullmatch(key):
        fail(400, "Identificativo non valido")
    return key, details.get("title") or details.get("name") or str(media_id)


async def identify(core, name):
    if Path(name).name != name or "/" in name or "\\" in name or name.startswith(".") or Path(name).suffix.lower() not in {".mp4", ".mkv"}:
        fail(400, "Sono ammessi solo file MP4 o MKV con nome valido")
    key, title = await identify_target(core.fetch_tmdb_data, Path(name).stem)
    _, media_id, *episode = key.split("/")
    ext = Path(name).suffix.lower()
    canonical = f"Serie S{int(episode[0]):02d}E{int(episode[1]):02d} [tmdb-{media_id}]{ext}" if episode else f"Film [tmdb-{media_id}]{ext}"
    return key, canonical, title


def install_studio_dashboard(app, core):
    for folder in (INBOX, MEDIA, JOBS):
        folder.mkdir(parents=True, exist_ok=True)

    def admin_only(admin=Depends(core.get_current_admin)):
        # Studio aperto ad admin nominati e superadmin; i controlli frontend non sono confini di sicurezza.
        if admin.get("role") not in ("admin", "superadmin"):
            fail(403, "Lo Studio richiede un account amministratore")
        return admin

    @app.get("/api/admin/studio/v1/jobs")
    async def list_jobs(admin=Depends(admin_only)):
        rows = sorted(jobs(), key=lambda j: j.get("created", 0), reverse=True)[:200]
        return {"items": [job_status(j) for j in rows],
                "free": shutil.disk_usage(BASE).free, "chunk": CHUNK,
                "importer": importer_alive(), "persistent": storage_persistent()}

    @app.post("/api/admin/studio/v1/start")
    async def start(data: UploadStart, admin=Depends(admin_only)):
        if not data.authorized:
            fail(400, "Confermare i diritti di distribuzione del contenuto")
        if not storage_persistent() and os.environ.get("STUDIO_ALLOW_EPHEMERAL") != "1":
            # Su un disco che si azzera a ogni riavvio o pubblicazione il video andrebbe perso: meglio rifiutare.
            fail(409, "Questo server non ha uno spazio permanente: il video andrebbe perso al prossimo riavvio. "
                      "Configura STUDIO_DATA_DIR su un disco persistente prima di caricare.")
        key, name, title = await identify(core, data.filename)
        async with LOCK:
            if library_file(key) or any((INBOX / Path(name).with_suffix(ext)).exists() for ext in (".mp4", ".mkv")):
                fail(409, "Questo contenuto è già presente o in importazione")
            existing = list(jobs())
            same = [j for j in existing if j["key"] == key]
            for j in same:
                # Ripresa senza dati del browser: stesso file (nome e dimensione) ancora da completare.
                if j["state"] == "uploading" and j["name"] == data.filename and j["size"] == data.size:
                    return {**job_status(j), "chunk": CHUNK, "resumed": True}
            if same:
                fail(409, "Caricamento già registrato: riprendere o annullare quello esistente")
            remaining = sum(max(0, j["size"] - offset(j)) + j["size"]
                            for j in existing if j["state"] == "uploading")
            remaining += sum(j["size"] for j in existing
                             if j["state"] == "queued" and not library_file(j["key"]))
            if shutil.disk_usage(BASE).free < remaining + data.size * 2 + RESERVE:
                fail(507, "Spazio insufficiente per originale e copia elaborata")
            job = {"id": uuid.uuid4().hex, "name": data.filename, "canonical": name, "title": title,
                   "key": key, "size": data.size, "state": "uploading", "created": time.time()}
            store_job(job)
            return {**job_status(job), "chunk": CHUNK}

    @app.get("/api/admin/studio/v1/jobs/{job_id}")
    async def status(job_id: str, admin=Depends(admin_only)):
        return {**job_status(read_job(job_id)), "chunk": CHUNK}

    @app.put("/api/admin/studio/v1/jobs/{job_id}/chunk")
    async def chunk(job_id: str, request: Request, at: int, admin=Depends(admin_only)):
        try:
            length = int(request.headers.get("content-length", "0"))
        except ValueError:
            fail(400, "Dimensione blocco non valida")
        if not 0 < length <= CHUNK:
            fail(413, "Blocco troppo grande")
        body = bytearray()
        async for part in request.stream():
            if len(body) + len(part) > length:
                fail(413, "Blocco troppo grande")
            body.extend(part)
        if len(body) != length:
            fail(400, "Blocco incompleto")
        async with LOCK:
            job = read_job(job_id)
            if job["state"] != "uploading":
                fail(409, "Caricamento già concluso")
            if at != offset(job) or at + length > job["size"]:
                fail(409, "Offset non valido: riprendere dall'offset del server")
            if shutil.disk_usage(BASE).free < length + RESERVE:
                fail(507, "Spazio insufficiente")
            with (JOBS / (job_id + ".part")).open("ab") as file:
                try:
                    file.write(body)
                    file.flush()
                except OSError:
                    file.truncate(at)
                    raise
            return {"offset": at + length}

    @app.post("/api/admin/studio/v1/jobs/{job_id}/finish")
    async def finish(job_id: str, admin=Depends(admin_only)):
        async with LOCK:
            job = read_job(job_id)
            if job["state"] == "queued":
                return job_status(job)
            part = JOBS / (job_id + ".part")
            if offset(job) != job["size"]:
                fail(409, "Caricamento incompleto")
            target = INBOX / job["canonical"]
            try:
                os.link(part, target)
            except FileExistsError:
                # Recover if interrupted after linking but before persisting state.
                if not os.path.samefile(part, target):
                    fail(409, "File già presente")
            job["state"] = "queued"
            store_job(job)
            part.unlink(missing_ok=True)
            return job_status(job)

    @app.delete("/api/admin/studio/v1/jobs/{job_id}")
    async def discard(job_id: str, admin=Depends(admin_only)):
        async with LOCK:
            job = read_job(job_id)
            status = job_status(job)["state"]
            if status == "ready":
                fail(409, "Non è possibile annullare un contenuto già pubblicato nell'archivio")
            if status in ("analyzing", "converting", "verifying"):
                fail(409, "Elaborazione in corso: attendere la fine o l'errore prima di annullare")
            part = JOBS / (job_id + ".part")
            target = INBOX / job["canonical"]
            if job["state"] == "uploading":
                if part.exists() and target.exists() and os.path.samefile(part, target):
                    fail(409, "Importazione già avviata")
                part.unlink(missing_ok=True)
            else:
                # In coda o fallito: si toglie dalla cartella dell'importatore il file di questo caricamento.
                target.unlink(missing_ok=True)
                outcome_file(job["key"]).unlink(missing_ok=True)
            (JOBS / (job_id + ".json")).unlink(missing_ok=True)
            return {"success": True}

    _avail = {"at": 0.0, "data": None}

    @app.get("/api/public/local-video/available")
    async def available():
        """Solo gli ID TMDB dei titoli con almeno un video pronto (per il pulsante Riproduci)."""
        import time
        now = time.time()
        if _avail["data"] is None or now - _avail["at"] > 30:
            movie, tv = set(), set()
            for file in MEDIA.rglob("*.mp4"):
                key = file.relative_to(MEDIA).with_suffix("").as_posix()
                if KEY.fullmatch(key) and metadata(key):
                    kind, raw_id = key.split("/")[:2]
                    (tv if kind == "tv" else movie).add(int(raw_id))
            _avail["data"] = {"movie": sorted(movie), "tv": sorted(tv)}
            _avail["at"] = now
        return _avail["data"]

    @app.get("/api/local-video/library")
    async def library(page: int = 1, user=Depends(core.get_current_user)):
        page = max(1, page)
        valid = []
        for file in MEDIA.rglob("*.mp4"):
            key = file.relative_to(MEDIA).with_suffix("").as_posix()
            if KEY.fullmatch(key):
                meta = metadata(key)
                if meta:
                    valid.append((key, meta, file.stat().st_mtime))
        valid.sort(key=lambda x: (-x[2], x[0]))
        batch = valid[(page - 1) * 24:page * 24]
        limit = asyncio.Semaphore(4)

        async def describe(key, meta):
            kind, raw_id, *parts = key.split("/")
            media_id = int(raw_id)
            async with limit:
                info = await core.fetch_tmdb_data(f"/{kind}/{media_id}") or {}
            return {"key": key, "type": kind, "id": media_id,
                    "title": info.get("title") or info.get("name") or f"TMDB {media_id}",
                    "poster": info.get("poster_path"),
                    "season": int(parts[0]) if parts else None,
                    "episode": int(parts[1]) if parts else None,
                    "quality": meta.get("quality"), "hdr": meta.get("hdr", False),
                    "italian": meta.get("italian", False)}

        return {"items": await asyncio.gather(*(describe(k, m) for k, m, _ in batch)),
                "total": len(valid), "page": page}
