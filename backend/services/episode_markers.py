"""Marker intro/recap per episodio (Salta intro / Salta recap nel player).

Non esistono capitoli/marker nelle sorgenti Bunny attuali: i tempi li imposta
l'admin in Studio per singolo episodio. Senza marker il player non mostra
pulsanti di salto (niente salti a caso).
"""
from datetime import datetime, timezone
from typing import Optional

from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field, model_validator

MAX_MARKER_SECONDS = 4 * 3600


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


def public_markers(doc):
    if not doc:
        return {"intro": None, "recap": None}
    out = {}
    for kind in ("intro", "recap"):
        value = doc.get(kind)
        try:
            out[kind] = MarkerRange(**value).model_dump() if value else None
        except Exception:
            out[kind] = None
    return out


def register_episode_markers(router, db, get_current_admin):
    col = db["episode_markers"]

    def key(tmdb_id, season, episode):
        if tmdb_id <= 0 or season <= 0 or episode <= 0:
            raise HTTPException(422, "Serie, stagione o episodio non valido")
        return {"tmdb_id": tmdb_id, "season": season, "episode": episode}

    @router.get("/api/public/tv/{tmdb_id}/{season}/{episode}/markers")
    def get_markers(tmdb_id: int, season: int, episode: int):
        return public_markers(col.find_one(key(tmdb_id, season, episode)))

    @router.put("/api/admin/tv/{tmdb_id}/{season}/{episode}/markers")
    def put_markers(tmdb_id: int, season: int, episode: int, data: EpisodeMarkers,
                    admin=Depends(get_current_admin)):
        values = {**key(tmdb_id, season, episode),
                  "intro": data.intro.model_dump() if data.intro else None,
                  "recap": data.recap.model_dump() if data.recap else None,
                  "updated_at": datetime.now(timezone.utc),
                  "updated_by": str((admin or {}).get("email") or (admin or {}).get("username") or "admin")}
        col.update_one(key(tmdb_id, season, episode), {"$set": values}, upsert=True)
        return public_markers(values)

    @router.delete("/api/admin/tv/{tmdb_id}/{season}/{episode}/markers")
    def delete_markers(tmdb_id: int, season: int, episode: int,
                       _admin=Depends(get_current_admin)):
        col.delete_one(key(tmdb_id, season, episode))
        return {"intro": None, "recap": None}
