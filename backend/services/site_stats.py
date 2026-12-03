"""
Statistiche delle visite gestite dal sito stesso, senza cookie e senza dati personali.

Cosa si conserva: soltanto contatori aggregati per giorno (pagine viste, visite, tipo di
dispositivo, pagine più viste, siti di provenienza). Non si salvano indirizzi IP, user agent,
identificativi o percorsi individuali, quindi nessun dato è riconducibile a una persona.
È lo stesso perimetro che il Garante privacy (linee guida cookie del 10 giugno 2021) considera
equiparabile agli strumenti tecnici: statistica aggregata, di prima parte, senza incroci.

Una "visita" è l'inizio di una sessione di navigazione, segnalato dal browser con `start: true`
(un flag in sessionStorage, che si cancella chiudendo la scheda).
"""
from __future__ import annotations

import re
import time
from collections import deque
from datetime import datetime, timedelta, timezone
from typing import Dict, Optional
from urllib.parse import urlsplit

from fastapi import Depends, Query, Request, Response
from pydantic import BaseModel, Field

from services.security import client_ip

KEEP_DAYS = 400
BOTS = re.compile(
    r"bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|facebookexternalhit|"
    r"embedly|quora link|whatsapp|telegram|discord|monitor|uptime|curl|wget|python|httpx|axios|go-http",
    re.I,
)
TV = re.compile(r"smart-?tv|tizen|web0s|webos|hbbtv|netcast|viera|bravia|aftb|aftm|aftt|aftk|crkey|android tv|googletv|roku|vidaa", re.I)
TABLET = re.compile(r"ipad|tablet|kindle|silk|playbook|(android(?!.*mobile))", re.I)
MOBILE = re.compile(r"mobi|iphone|ipod|android|blackberry|opera mini|windows phone", re.I)
# Segmenti che possono contenere segreti o identificativi personali: non finiscono mai nelle statistiche.
SECRET_PREFIXES = ("/invito/", "/reset", "/verifica", "/auth/")
LONG_TOKEN = re.compile(r"^[A-Za-z0-9_\-]{32,}$")
OWN_HOSTS = ("doveguardarlo.eu", "www.doveguardarlo.eu", "flixit-a28.pages.dev", "localhost", "127.0.0.1")


class VisitIn(BaseModel):
    path: str = Field(default="/", max_length=400)
    ref: str = Field(default="", max_length=400)
    start: bool = False


def device_of(ua: str) -> str:
    if TV.search(ua):
        return "tv"
    if TABLET.search(ua):
        return "tablet"
    if MOBILE.search(ua):
        return "mobile"
    return "desktop"


def clean_path(raw: str) -> Optional[str]:
    path = (raw or "/").split("?", 1)[0].split("#", 1)[0].strip() or "/"
    if not path.startswith("/"):
        return None
    path = re.sub(r"/{2,}", "/", path).lower()
    if path.startswith("/admin") or path.startswith("/api/"):
        return None
    for prefix in SECRET_PREFIXES:
        if path.startswith(prefix):
            return prefix.rstrip("/") + "/…" if prefix.endswith("/") else prefix
    parts = ["…" if LONG_TOKEN.match(p) else p for p in path.split("/")]
    path = "/".join(parts)
    if len(path) > 1:
        path = path.rstrip("/")
    return path[:120]


def referrer_host(raw: str) -> Optional[str]:
    if not raw:
        return None
    try:
        host = (urlsplit(raw).hostname or "").lower()
    except ValueError:
        return None
    if not host or host in OWN_HOSTS or host.endswith(".flixit-a28.pages.dev"):
        return None
    if host.startswith("www."):
        host = host[4:]
    if host.startswith("m.") or host.startswith("l."):
        host = host[2:]
    return host[:80]


class RateLimit:
    """Limite in memoria per IP (l'IP non viene scritto da nessuna parte)."""

    def __init__(self, limit: int = 120, window: float = 600.0):
        self.limit, self.window = limit, window
        self.hits: Dict[str, deque] = {}

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        q = self.hits.setdefault(key, deque())
        while q and now - q[0] > self.window:
            q.popleft()
        if len(q) >= self.limit:
            return False
        q.append(now)
        if len(self.hits) > 20000:  # non cresce senza limiti
            for k in list(self.hits)[:10000]:
                self.hits.pop(k, None)
        return True


def register_site_stats(app, core):
    days_col = core.db["site_visits_daily"]
    paths_col = core.db["site_visits_paths"]
    refs_col = core.db["site_visits_refs"]
    for col, keys in ((days_col, [("day", 1)]), (paths_col, [("day", 1), ("path", 1)]), (refs_col, [("day", 1), ("host", 1)])):
        try:
            col.create_index(keys, unique=True)
            col.create_index("expires_at", expireAfterSeconds=0)
        except Exception:
            pass
    limiter = RateLimit()

    @app.post("/api/public/visit", status_code=204)
    def record_visit(data: VisitIn, request: Request):
        ua = request.headers.get("user-agent", "")
        if not ua or BOTS.search(ua) or not limiter.allow(client_ip(request)):
            return Response(status_code=204)
        path = clean_path(data.path)
        if path is None:
            return Response(status_code=204)
        moment = datetime.now(timezone.utc)
        day = moment.strftime("%Y-%m-%d")
        expires = moment + timedelta(days=KEEP_DAYS)
        inc = {"views": 1}
        if data.start:
            inc["visits"] = 1
            inc[f"devices.{device_of(ua)}"] = 1
        days_col.update_one({"day": day}, {"$inc": inc, "$setOnInsert": {"expires_at": expires}}, upsert=True)
        paths_col.update_one({"day": day, "path": path}, {"$inc": {"views": 1}, "$setOnInsert": {"expires_at": expires}}, upsert=True)
        host = referrer_host(data.ref) if data.start else None
        if host:
            refs_col.update_one({"day": day, "host": host}, {"$inc": {"visits": 1}, "$setOnInsert": {"expires_at": expires}}, upsert=True)
        return Response(status_code=204)

    @app.get("/api/admin/visits")
    def visits_report(days: int = Query(30, ge=1, le=365), admin=Depends(core.get_current_admin)):
        today = datetime.now(timezone.utc).date()
        first = (today - timedelta(days=days - 1)).strftime("%Y-%m-%d")
        rows = {d["day"]: d for d in days_col.find({"day": {"$gte": first}}, {"_id": 0})}
        series, totals, devices = [], {"views": 0, "visits": 0}, {"desktop": 0, "mobile": 0, "tablet": 0, "tv": 0}
        for i in range(days):
            day = (today - timedelta(days=days - 1 - i)).strftime("%Y-%m-%d")
            row = rows.get(day, {})
            series.append({"day": day, "views": row.get("views", 0), "visits": row.get("visits", 0)})
            totals["views"] += row.get("views", 0)
            totals["visits"] += row.get("visits", 0)
            for k, v in (row.get("devices") or {}).items():
                devices[k] = devices.get(k, 0) + v
        top_paths = list(paths_col.aggregate([
            {"$match": {"day": {"$gte": first}}},
            {"$group": {"_id": "$path", "views": {"$sum": "$views"}}},
            {"$sort": {"views": -1}}, {"$limit": 15},
        ]))
        top_refs = list(refs_col.aggregate([
            {"$match": {"day": {"$gte": first}}},
            {"$group": {"_id": "$host", "visits": {"$sum": "$visits"}}},
            {"$sort": {"visits": -1}}, {"$limit": 10},
        ]))
        return {
            "days": series,
            "totals": totals,
            "devices": devices,
            "pages": [{"path": p["_id"], "views": p["views"]} for p in top_paths],
            "referrers": [{"host": r["_id"], "visits": r["visits"]} for r in top_refs],
            "since": first,
        }
