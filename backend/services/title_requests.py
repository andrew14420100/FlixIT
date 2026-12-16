"""«Richiedi un titolo»: gli utenti registrati chiedono film/serie non in catalogo.

- POST   /api/title-requests                      crea una richiesta (login richiesto)
- GET    /api/title-requests/mine                 le mie richieste
- GET    /api/title-requests                      elenco pubblico «già richiesti» + statistiche
                                                  (login facoltativo: con token aggiunge
                                                  is_mine/supported_by_me; mai dati personali)
- POST   /api/title-requests/{id}/support         sostieni / ritira il sostegno (toggle)
- GET    /api/admin/title-requests                elenco admin (ricerca, filtri, ordinamento)
- GET    /api/admin/title-requests/counts         conteggi per stato
- GET    /api/admin/title-requests/{id}           dettaglio admin
- PATCH  /api/admin/title-requests/{id}           stato / nota interna / nota pubblica
- DELETE /api/admin/title-requests/{id}           elimina

Anti-duplicati: lo stesso utente non può avere due richieste aperte per lo stesso
titolo (stesso tmdb_id, oppure stesso titolo normalizzato con anno/tipo compatibili):
la seconda creazione risponde 409 con l'id della richiesta esistente. Le richieste
di utenti diversi restano righe separate; in admin si vedono aggregate
(``duplicate_count``, ``aggregate_requests``, ``aggregate_support``) e chi vuole
può sostenere la richiesta di un altro invece di duplicarla.

Limiti anti-spam basati sul database: massimo 5 richieste all'ora e 20 al giorno
per utente (admin/superadmin esenti). Le notifiche usano la collezione
``notifications`` esistente (campana utente/admin, vedi support.py): nuova
richiesta -> admin; cambio di stato -> richiedente e sostenitori.
"""
from __future__ import annotations

import logging
import re
import unicodedata
import uuid
from datetime import datetime, timedelta, timezone
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import AliasChoices, BaseModel, Field, field_validator

logger = logging.getLogger(__name__)

STATUSES = ("pending", "accepted", "in_progress", "added", "rejected")
OPEN_STATUSES = ("pending", "accepted", "in_progress")
STATUS_LABELS = {
    "pending": "In attesa",
    "accepted": "Accettata",
    "in_progress": "In lavorazione",
    "added": "Aggiunta al catalogo",
    "rejected": "Non accolta",
}
MEDIA_TYPES = ("movie", "tv", "unknown")
MAX_PER_HOUR = 5
MAX_PER_DAY = 20
USER_LINK = "/richiedi-un-titolo"
_POSTER_RE = re.compile(r"^/[A-Za-z0-9][A-Za-z0-9._/-]*$")
_POSTER_URL_RE = re.compile(r"^https://image\.tmdb\.org/[A-Za-z0-9._/-]+$")
_ARTICLES = {"il", "lo", "la", "i", "gli", "le", "un", "uno", "una", "the", "a", "an", "l"}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def normalize_title(title: str) -> str:
    """Titolo confrontabile: senza accenti/punteggiatura/articolo iniziale, minuscolo."""
    text = unicodedata.normalize("NFKD", str(title or ""))
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r"[^a-z0-9]+", " ", text.casefold()).strip()
    words = text.split()
    if len(words) > 1 and words[0] in _ARTICLES:
        words = words[1:]
    return " ".join(words)


def dedupe_key(media_type: str, tmdb_id: Optional[int], normalized: str,
               year: Optional[int]) -> str:
    if tmdb_id:
        return f"tmdb:{media_type}:{tmdb_id}"
    return f"title:{normalized}:{year or ''}:{media_type}"


class TitleRequestCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    year: Optional[int] = None
    media_type: str = Field(default="unknown",
                            validation_alias=AliasChoices("media_type", "mediaType", "type"))
    tmdb_id: Optional[int] = Field(default=None, gt=0, lt=10 ** 9,
                                   validation_alias=AliasChoices("tmdb_id", "tmdbId"))
    poster_path: Optional[str] = Field(default=None, max_length=300,
                                       validation_alias=AliasChoices("poster_path", "posterPath"))
    note: str = Field(default="", max_length=1000,
                      validation_alias=AliasChoices("note", "notes", "message"))

    @field_validator("title", "note", mode="before")
    @classmethod
    def _strip(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("year")
    @classmethod
    def _year_range(cls, value):
        if value is None:
            return None
        max_year = datetime.now(timezone.utc).year + 5
        if not 1888 <= value <= max_year:
            raise ValueError(f"Anno non valido (1888-{max_year})")
        return value

    @field_validator("media_type", mode="before")
    @classmethod
    def _media_type(cls, value):
        value = str(value or "unknown").strip().casefold()
        value = {"film": "movie", "serie": "tv", "series": "tv", "serie tv": "tv",
                 "": "unknown"}.get(value, value)
        if value not in MEDIA_TYPES:
            raise ValueError("Tipo non valido (movie, tv o unknown)")
        return value

    @field_validator("poster_path")
    @classmethod
    def _poster(cls, value):
        if value is None:
            return None
        value = value.strip()
        if not value:
            return None
        if _POSTER_RE.match(value) or _POSTER_URL_RE.match(value):
            return value
        raise ValueError("Percorso locandina non valido")


class TitleRequestPatch(BaseModel):
    status: Optional[Literal["pending", "accepted", "in_progress", "added", "rejected"]] = None
    admin_note: Optional[str] = Field(default=None, max_length=2000)
    public_note: Optional[str] = Field(default=None, max_length=1000)

    @field_validator("admin_note", "public_note", mode="before")
    @classmethod
    def _strip(cls, value):
        return value.strip() if isinstance(value, str) else value


def _same_title(a: dict, media_type: str, tmdb_id: Optional[int],
                normalized: str, year: Optional[int]) -> bool:
    """True se la richiesta ``a`` è lo stesso titolo di quello descritto."""
    if tmdb_id and a.get("tmdb_id"):
        return int(a["tmdb_id"]) == int(tmdb_id) and (
            a.get("media_type") in (media_type, "unknown") or media_type == "unknown")
    if a.get("normalized_title") != normalized:
        return False
    if a.get("media_type") not in (media_type, "unknown") and media_type != "unknown":
        return False
    other_year = a.get("year")
    return not year or not other_year or int(year) == int(other_year)


def register_title_requests(app, core, notify=None) -> None:
    """Registra le rotte. ``core`` è server_core (db, get_current_user/admin,
    log_admin_action); ``notify`` è support.notify (stesso schema notifiche)."""
    col = core.db["title_requests"]
    notifications = core.db["notifications"]
    try:
        col.create_index("id", unique=True)
        col.create_index([("user_id", 1), ("created_at", -1)])
        col.create_index([("status", 1), ("created_at", -1)])
        col.create_index([("dedupe_key", 1), ("status", 1)])
        col.create_index([("normalized_title", 1), ("status", 1)])
        col.create_index([("support_count", -1), ("created_at", -1)])
    except Exception:
        pass

    def send_notification(recipient, ntype, title, body, link, user_id=None):
        try:
            if notify is not None:
                notify(recipient, ntype, title, body, link, user_id)
            else:
                notifications.insert_one({
                    "id": str(uuid.uuid4()), "recipient": recipient, "user_id": user_id,
                    "type": ntype, "title": title, "body": body, "link": link,
                    "read": False, "created_at": now_iso()})
        except Exception as exc:  # una notifica persa non deve far fallire la richiesta
            logger.warning("notifica richiesta titolo non salvata (%s)", exc.__class__.__name__)

    def log_action(action, request_id, metadata=None):
        try:
            core.log_admin_action(action, request_id, metadata or {})
        except Exception:
            pass

    def public_item(doc: dict, viewer_id: Optional[str] = None, admin: bool = False) -> dict:
        supporters = list(doc.get("supporters") or [])
        item = {
            "id": doc["id"],
            "title": doc.get("title"),
            "year": doc.get("year"),
            "media_type": doc.get("media_type", "unknown"),
            "tmdb_id": doc.get("tmdb_id"),
            "poster_path": doc.get("poster_path"),
            "status": doc.get("status", "pending"),
            "status_label": STATUS_LABELS.get(doc.get("status", "pending"), doc.get("status")),
            "public_note": doc.get("public_note") or "",
            "support_count": len(supporters),
            "supported_by_me": bool(viewer_id and viewer_id in supporters),
            "is_mine": bool(viewer_id and doc.get("user_id") == viewer_id),
            "created_at": doc.get("created_at"),
            "updated_at": doc.get("updated_at"),
        }
        # Alias camelCase, come nel resto dell'API catalogo.
        item.update({"mediaType": item["media_type"], "tmdbId": item["tmdb_id"],
                     "posterPath": item["poster_path"], "supportCount": item["support_count"],
                     "createdAt": item["created_at"], "updatedAt": item["updated_at"]})
        if item["is_mine"] or admin:
            item["note"] = doc.get("note") or ""
        if admin:
            item.update({
                "user_id": doc.get("user_id"),
                "user_email": doc.get("user_email"),
                "user_name": doc.get("user_name"),
                "admin_note": doc.get("admin_note") or "",
                "supporters": supporters,
                "status_changed_at": doc.get("status_changed_at"),
                "status_changed_by": doc.get("status_changed_by"),
            })
            group = _duplicate_group(doc)
            item["duplicate_count"] = len(group) - 1
            item["aggregate_requests"] = len(group)
            item["aggregate_support"] = sum(len(g.get("supporters") or []) for g in group)
        return item

    def _duplicate_group(doc: dict) -> List[dict]:
        """Richieste aperte dello stesso titolo (qualsiasi utente), inclusa ``doc``."""
        rows = list(col.find(
            {"$or": [{"dedupe_key": doc.get("dedupe_key")},
                     {"normalized_title": doc.get("normalized_title")}],
             "status": {"$in": list(OPEN_STATUSES)}}, {"_id": 0}))
        rows = [r for r in rows if _same_title(
            r, doc.get("media_type", "unknown"), doc.get("tmdb_id"),
            doc.get("normalized_title") or "", doc.get("year"))]
        if not any(r.get("id") == doc.get("id") for r in rows):
            rows.append(doc)
        return rows

    def _check_filters(status, media_type, sort, sorts):
        if status is not None and status not in STATUSES:
            raise HTTPException(status_code=400, detail="Stato non valido")
        if media_type is not None and media_type not in MEDIA_TYPES:
            raise HTTPException(status_code=400, detail="Tipo non valido")
        return sort if sort in sorts else "recent"

    def _list(filter_: dict, sort: str, page: int, limit: int):
        order = {"recent": [("created_at", -1)], "oldest": [("created_at", 1)],
                 "popular": [("support_count", -1), ("created_at", -1)],
                 "title": [("normalized_title", 1), ("created_at", -1)],
                 "updated": [("updated_at", -1)]}[sort]
        total = col.count_documents(filter_)
        docs = list(col.find(filter_, {"_id": 0}).sort(order)
                    .skip((page - 1) * limit).limit(limit))
        return docs, total

    def _search_filter(q: Optional[str], fields) -> dict:
        if not q or not q.strip():
            return {}
        pattern = re.escape(q.strip())
        return {"$or": [{f: {"$regex": pattern, "$options": "i"}} for f in fields]}

    def _optional_viewer(request: Request) -> Optional[dict]:
        """Utente dal token se presente e valido, altrimenti None (ospite).

        L'elenco «già richiesti» è pubblico: un token scaduto o assente non
        deve bloccarlo, mostra solo la vista ospite (senza is_mine/sostegni).
        """
        auth = request.headers.get("authorization", "")
        decode = getattr(core, "_decode_token_user", None)
        if auth.lower().startswith("bearer ") and len(auth) > 7:
            if decode is not None:
                try:
                    return decode(HTTPAuthorizationCredentials(
                        scheme="Bearer", credentials=auth[7:].strip()))
                except Exception:
                    return None
        elif decode is not None:
            return None  # produzione senza token: ospite, niente fallback
        # Core senza decoder (test/dev): la dipendenza utente decide lei.
        try:
            return core.get_current_user(request)
        except Exception:
            return None

    def _public_stats() -> dict:
        """Statistiche reali per la pagina pubblica: solo conteggi aggregati."""
        counts = {s: col.count_documents({"status": s}) for s in STATUSES}
        total_support = 0
        for doc in col.find({}, {"_id": 0, "support_count": 1, "supporters": 1}):
            stored = doc.get("support_count")
            total_support += int(stored) if stored is not None else len(doc.get("supporters") or [])
        return {"counts": counts, "total": sum(counts.values()),
                "open": sum(counts[s] for s in OPEN_STATUSES),
                "added": counts["added"],
                "in_progress": counts["accepted"] + counts["in_progress"],
                "total_support": total_support}

    router = APIRouter()

    # ---------- utente ----------
    @router.post("/api/title-requests", status_code=201)
    def create_request(data: TitleRequestCreate, user=Depends(core.get_current_user)):
        normalized = normalize_title(data.title)
        if not normalized:
            raise HTTPException(status_code=400, detail="Inserisci il titolo")
        mine_open = list(col.find(
            {"user_id": user["id"], "status": {"$in": list(OPEN_STATUSES)}}, {"_id": 0}))
        for existing in mine_open:
            if _same_title(existing, data.media_type, data.tmdb_id, normalized, data.year):
                return JSONResponse(status_code=409, content={"detail": {
                    "code": "duplicate_title_request",
                    "message": "Hai già una richiesta aperta per questo titolo",
                    "id": existing["id"],
                    "request": public_item(existing, user["id"])}})
        if user.get("role") not in ("admin", "superadmin"):
            now = datetime.now(timezone.utc)
            for hours, cap, label in ((1, MAX_PER_HOUR, "nell'ultima ora"),
                                      (24, MAX_PER_DAY, "nelle ultime 24 ore")):
                since = (now - timedelta(hours=hours)).isoformat()
                if col.count_documents({"user_id": user["id"],
                                        "created_at": {"$gte": since}}) >= cap:
                    raise HTTPException(status_code=429, detail={
                        "code": "rate_limited",
                        "message": f"Hai già inviato {cap} richieste {label}: riprova più tardi"})
        ts = now_iso()
        doc = {
            "id": str(uuid.uuid4()), "user_id": user["id"],
            "user_email": user.get("email"), "user_name": user.get("name"),
            "title": data.title, "normalized_title": normalized, "year": data.year,
            "media_type": data.media_type, "tmdb_id": data.tmdb_id,
            "poster_path": data.poster_path, "note": data.note,
            "dedupe_key": dedupe_key(data.media_type, data.tmdb_id, normalized, data.year),
            "status": "pending", "admin_note": "", "public_note": "",
            "supporters": [], "support_count": 0,
            "created_at": ts, "updated_at": ts,
            "status_changed_at": ts, "status_changed_by": None,
        }
        col.insert_one(dict(doc))
        who = user.get("name") or user.get("email") or "Un utente"
        send_notification("admin", "title_request_new",
                          f"Nuova richiesta titolo: {data.title}",
                          f"{who} · {data.media_type}" + (f" · {data.year}" if data.year else ""),
                          f"/admin/richieste-titoli?id={doc['id']}")
        return public_item(doc, user["id"])

    @router.get("/api/title-requests/mine")
    def my_requests(user=Depends(core.get_current_user)):
        docs = list(col.find({"user_id": user["id"]}, {"_id": 0})
                    .sort([("created_at", -1)]).limit(100))
        counts = {s: sum(1 for d in docs if d.get("status") == s) for s in STATUSES}
        return {"items": [public_item(d, user["id"]) for d in docs],
                "total": len(docs), "counts": counts}

    @router.get("/api/title-requests")
    def list_requests(request: Request, q: Optional[str] = None,
                      status: Optional[str] = None,
                      media_type: Optional[str] = None, sort: str = "popular",
                      page: int = Query(1, ge=1), limit: int = Query(30, ge=1, le=100)):
        """Elenco pubblico «già richiesti» (aperte di default) + statistiche.

        Visibile anche agli ospiti; con un token valido ogni riga dice anche
        se è mia / se l'ho già sostenuta. Nessun dato personale nelle righe.
        """
        sort = _check_filters(status, media_type, sort, ("recent", "oldest", "popular", "title"))
        filter_ = {"status": {"$in": [status] if status else list(OPEN_STATUSES)}}
        if media_type:
            filter_["media_type"] = media_type
        filter_.update(_search_filter(q, ("title", "normalized_title")))
        docs, total = _list(filter_, sort, page, limit)
        viewer = _optional_viewer(request)
        viewer_id = viewer.get("id") if viewer else None
        return {"items": [public_item(d, viewer_id) for d in docs],
                "total": total, "page": page, "limit": limit,
                "stats": _public_stats()}

    @router.post("/api/title-requests/{request_id}/support")
    def toggle_support(request_id: str, user=Depends(core.get_current_user)):
        doc = col.find_one({"id": request_id}, {"_id": 0})
        if not doc:
            raise HTTPException(status_code=404, detail="Richiesta non trovata")
        if doc.get("user_id") == user["id"]:
            raise HTTPException(status_code=400, detail="È già una tua richiesta")
        if doc.get("status") not in OPEN_STATUSES:
            raise HTTPException(status_code=400,
                                detail="Questa richiesta non è più aperta ai sostegni")
        supporters = list(doc.get("supporters") or [])
        if user["id"] in supporters:
            supporters.remove(user["id"])
            supported = False
        else:
            supporters.append(user["id"])
            supported = True
        col.update_one({"id": request_id},
                       {"$set": {"supporters": supporters,
                                 "support_count": len(supporters),
                                 "updated_at": now_iso()}})
        item = public_item(col.find_one({"id": request_id}, {"_id": 0}), user["id"])
        item["supported"] = supported
        return item

    # ---------- admin (admin = superadmin, vedi services/admin_permissions) ----------
    def _counts() -> dict:
        counts = {s: col.count_documents({"status": s}) for s in STATUSES}
        return {"counts": counts, "total": sum(counts.values()),
                "open": sum(counts[s] for s in OPEN_STATUSES),
                "media_types": {m: col.count_documents({"media_type": m})
                                for m in MEDIA_TYPES}}

    @router.get("/api/admin/title-requests")
    def admin_list(q: Optional[str] = None, status: Optional[str] = None,
                   media_type: Optional[str] = None, sort: str = "recent",
                   page: int = Query(1, ge=1), limit: int = Query(50, ge=1, le=100),
                   admin=Depends(core.get_current_admin)):
        sort = _check_filters(status, media_type, sort,
                              ("recent", "oldest", "popular", "title", "updated"))
        filter_ = {}
        if status:
            filter_["status"] = status
        if media_type:
            filter_["media_type"] = media_type
        filter_.update(_search_filter(
            q, ("title", "normalized_title", "user_email", "user_name", "note")))
        docs, total = _list(filter_, sort, page, limit)
        summary = _counts()
        return {"items": [public_item(d, admin.get("id"), admin=True) for d in docs],
                "total": total, "page": page, "limit": limit,
                "counts": summary["counts"], "open": summary["open"],
                "total_all": summary["total"], "media_types": summary["media_types"]}

    @router.get("/api/admin/title-requests/counts")
    def admin_counts(admin=Depends(core.get_current_admin)):
        return _counts()

    @router.get("/api/admin/title-requests/{request_id}")
    def admin_get(request_id: str, admin=Depends(core.get_current_admin)):
        doc = col.find_one({"id": request_id}, {"_id": 0})
        if not doc:
            raise HTTPException(status_code=404, detail="Richiesta non trovata")
        return public_item(doc, admin.get("id"), admin=True)

    @router.patch("/api/admin/title-requests/{request_id}")
    def admin_patch(request_id: str, data: TitleRequestPatch,
                    admin=Depends(core.get_current_admin)):
        if not data.model_fields_set:
            raise HTTPException(status_code=400, detail="Nessuna modifica indicata")
        doc = col.find_one({"id": request_id}, {"_id": 0})
        if not doc:
            raise HTTPException(status_code=404, detail="Richiesta non trovata")
        upd = {"updated_at": now_iso()}
        status_changed = data.status is not None and data.status != doc.get("status")
        if data.status is not None:
            upd["status"] = data.status
            if status_changed:
                upd["status_changed_at"] = upd["updated_at"]
                upd["status_changed_by"] = admin.get("id")
        if data.admin_note is not None:
            upd["admin_note"] = data.admin_note
        if data.public_note is not None:
            upd["public_note"] = data.public_note
        col.update_one({"id": request_id}, {"$set": upd})
        updated = col.find_one({"id": request_id}, {"_id": 0})
        if status_changed:
            label = STATUS_LABELS[data.status]
            body = (updated.get("public_note") or "").strip() or {
                "pending": "La tua richiesta è di nuovo in attesa di valutazione.",
                "accepted": "La richiesta è stata accettata: il titolo verrà aggiunto.",
                "in_progress": "Stiamo lavorando per aggiungere questo titolo.",
                "added": "Il titolo è ora disponibile nel catalogo.",
                "rejected": "Non possiamo aggiungere questo titolo al momento.",
            }[data.status]
            recipients = {doc.get("user_id")} | set(doc.get("supporters") or [])
            for uid in recipients:
                if uid:
                    send_notification("user", "title_request_status",
                                      f"Richiesta «{doc.get('title')}»: {label}",
                                      body, USER_LINK, uid)
            log_action("title_request_status", request_id,
                       {"status": data.status, "previous_status": doc.get("status")})
        elif data.admin_note is not None or data.public_note is not None:
            log_action("title_request_note", request_id, {})
        return public_item(updated, admin.get("id"), admin=True)

    @router.delete("/api/admin/title-requests/{request_id}")
    def admin_delete(request_id: str, admin=Depends(core.get_current_admin)):
        doc = col.find_one({"id": request_id}, {"_id": 0, "title": 1})
        if not doc:
            raise HTTPException(status_code=404, detail="Richiesta non trovata")
        col.delete_one({"id": request_id})
        log_action("title_request_delete", request_id, {"title": doc.get("title")})
        return {"ok": True}

    app.include_router(router)
