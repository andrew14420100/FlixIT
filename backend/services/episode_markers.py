"""Marker intro/recap/crediti per episodio (Salta intro / Salta recap / countdown).

I tempi possono essere impostati a mano dall'admin in Studio oppure rilevati
automaticamente confrontando l'audio tra episodi della stessa serie
(services/marker_detection.py). I valori manuali non vengono mai sovrascritti
dal rilevamento automatico; anche una cancellazione manuale resta tale finché
l'admin non chiede esplicitamente un nuovo rilevamento da Studio.

Schema documento `episode_markers`:
    {tmdb_id, season, episode,
     intro: {start, end}|None, recap: {start, end}|None,
     credits_start: float|None,
     sources: {intro|recap|credits_start:
                 {source: "manual"|"auto", confidence: float|None,
                  detected_at: str|None}},
     auto_attempted_at, auto_status, updated_at, updated_by}
Documenti vecchi senza `sources`/`credits_start` restano validi: un valore
presente è considerato manuale (impostato in Studio).
"""
import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field, model_validator

logger = logging.getLogger("episode_markers")

MAX_MARKER_SECONDS = 4 * 3600
MARKER_FIELDS = ("intro", "recap", "credits_start")


class MarkerRange(BaseModel):
    start: float = Field(ge=0, le=MAX_MARKER_SECONDS)
    end: float = Field(gt=0, le=MAX_MARKER_SECONDS)

    @model_validator(mode="after")
    def _ordered(self):
        if self.end <= self.start:
            raise ValueError("La fine deve essere dopo l'inizio")
        if self.end - self.start > 900:
            raise ValueError("Intervallo troppo lungo (massimo 15 minuti)")
        return self


class EpisodeMarkers(BaseModel):
    intro: Optional[MarkerRange] = None
    recap: Optional[MarkerRange] = None
    credits_start: Optional[float] = Field(default=None, gt=0, le=MAX_MARKER_SECONDS)

    @model_validator(mode="after")
    def _credits_after_intro(self):
        if self.credits_start is not None and self.intro is not None \
                and self.credits_start <= self.intro.end:
            raise ValueError("I titoli di coda devono iniziare dopo l'intro")
        return self


def _public_source(doc, field, value):
    raw = ((doc or {}).get("sources") or {}).get(field) or {}
    source = raw.get("source") if isinstance(raw, dict) else None
    if source not in ("manual", "auto"):
        # Valore presente senza provenienza: documento vecchio, impostato a mano.
        return {"source": "manual", "confidence": None, "detected_at": None} if value else None
    confidence = raw.get("confidence")
    try:
        confidence = round(float(confidence), 3) if confidence is not None else None
    except (TypeError, ValueError):
        confidence = None
    detected_at = raw.get("detected_at")
    if hasattr(detected_at, "isoformat"):
        detected_at = detected_at.isoformat()
    return {"source": source, "confidence": confidence,
            "detected_at": detected_at if isinstance(detected_at, str) else None}


def public_markers(doc):
    """Risposta pubblica: intro/recap invariati, più credits_start e provenienza."""
    out = {}
    for kind in ("intro", "recap"):
        value = (doc or {}).get(kind)
        try:
            out[kind] = MarkerRange(**value).model_dump() if value else None
        except Exception:
            out[kind] = None
    credits = (doc or {}).get("credits_start")
    try:
        credits = float(credits)
        out["credits_start"] = credits if 0 < credits <= MAX_MARKER_SECONDS else None
    except (TypeError, ValueError):
        out["credits_start"] = None
    out["sources"] = {field: _public_source(doc, field, out[field]) for field in MARKER_FIELDS}
    return out


def register_episode_markers(router, db, get_current_admin):
    col = db["episode_markers"]
    try:
        col.create_index([("tmdb_id", 1), ("season", 1), ("episode", 1)], unique=True)
    except Exception:
        pass

    # Rilevamento automatico: se non è importabile (es. numpy assente) i marker
    # manuali continuano a funzionare e il player semplicemente non salta.
    try:
        from services import marker_detection
    except Exception:
        logger.exception("marker_detection non disponibile: solo marker manuali")
        marker_detection = None

    def key(tmdb_id, season, episode):
        if tmdb_id <= 0 or season <= 0 or episode <= 0:
            raise HTTPException(422, "Serie, stagione o episodio non valido")
        return {"tmdb_id": tmdb_id, "season": season, "episode": episode}

    @router.get("/api/public/tv/{tmdb_id}/{season}/{episode}/markers")
    def get_markers(tmdb_id: int, season: int, episode: int):
        doc = col.find_one(key(tmdb_id, season, episode))
        if marker_detection is not None:
            # Risposta immediata: se mancano intro/crediti e la serie ha almeno
            # due sorgenti, il rilevamento parte in background (deduplicato e
            # con throttle) e i marker compariranno alle richieste successive.
            try:
                marker_detection.maybe_trigger_episode(db, doc, tmdb_id, season, episode)
            except Exception:
                logger.exception("trigger rilevamento marker fallito")
        return public_markers(doc)

    @router.put("/api/admin/tv/{tmdb_id}/{season}/{episode}/markers")
    def put_markers(tmdb_id: int, season: int, episode: int, data: EpisodeMarkers,
                    admin=Depends(get_current_admin)):
        """Aggiorna solo i campi presenti nel payload.

        Un client vecchio che manda solo intro/recap non cancella i crediti
        rilevati; per cancellare un campo va mandato esplicitamente null
        (cancellazione manuale: l'automatico non lo ricreerà da solo).
        """
        k = key(tmdb_id, season, episode)
        existing = col.find_one(k) or {}
        values = dict(existing)
        values.update(k)
        sources = dict(existing.get("sources") or {})
        for field in MARKER_FIELDS:
            if field not in data.model_fields_set:
                continue
            value = getattr(data, field)
            values[field] = value.model_dump() if isinstance(value, MarkerRange) else value
            sources[field] = {"source": "manual", "confidence": None, "detected_at": None}
        values["sources"] = sources
        values["updated_at"] = datetime.now(timezone.utc)
        values["updated_by"] = str((admin or {}).get("email") or (admin or {}).get("username") or "admin")
        values.pop("_id", None)
        col.update_one(k, {"$set": values}, upsert=True)
        return public_markers(values)

    @router.delete("/api/admin/tv/{tmdb_id}/{season}/{episode}/markers")
    def delete_markers(tmdb_id: int, season: int, episode: int,
                       _admin=Depends(get_current_admin)):
        # Tombstone manuale invece di cancellare il documento: altrimenti la
        # prima riproduzione ricreerebbe subito i marker appena rimossi.
        # Da Studio, "Rileva automaticamente" può comunque ripopolarli.
        k = key(tmdb_id, season, episode)
        values = {**k, "intro": None, "recap": None, "credits_start": None,
                  "sources": {field: {"source": "manual", "confidence": None, "detected_at": None}
                              for field in MARKER_FIELDS},
                  "updated_at": datetime.now(timezone.utc)}
        col.update_one(k, {"$set": values}, upsert=True)
        return public_markers(values)

    if marker_detection is not None:
        marker_detection.register_marker_detection(router, db, get_current_admin)
