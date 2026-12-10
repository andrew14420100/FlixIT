"""Errori JavaScript dei visitatori, raccolti per accorgersene prima delle segnalazioni.

POST /api/public/client-errors riceve dal browser al massimo pochi errori per pagina (vedi
frontend/src/utils/errorReporting.js). Niente dati personali: niente IP salvato (solo per il limite),
niente parametri degli indirizzi, messaggi troncati. Memoria fissa: gli ultimi 200 eventi e un
contatore per firma (al massimo 300 firme), visibili in /api/admin/health/details.
"""
import re
from collections import OrderedDict, deque
from datetime import datetime, timezone

from fastapi import Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

from secrets_config import redact
from services.security import client_ip
from services.site_stats import RateLimit

_recent: deque = deque(maxlen=200)
_counts: "OrderedDict[str, dict]" = OrderedDict()
_limit = RateLimit(limit=20, window=60.0)
_NO_QUERY = re.compile(r"[?#].*$")


class ClientError(BaseModel):
    kind: str = Field(default="error", max_length=20)
    message: str = Field(default="", max_length=600)
    source: str = Field(default="", max_length=300)
    line: int = 0
    column: int = 0
    page: str = Field(default="", max_length=300)
    release: str = Field(default="", max_length=20)
    browser: str = Field(default="", max_length=40)


def _clean_path(value: str) -> str:
    value = _NO_QUERY.sub("", value or "")
    value = re.sub(r"^https?://[^/]+", "", value)
    return value[:160]


def stats() -> dict:
    return {
        "ultimi": list(_recent)[-20:],
        "piu_frequenti": sorted(_counts.values(), key=lambda c: -c["volte"])[:15],
    }


def register_client_errors(app) -> None:
    @app.post("/api/public/client-errors", status_code=204)
    async def client_errors(data: ClientError, request: Request):
        if not _limit.allow(client_ip(request)):
            return Response(status_code=204)  # in silenzio: il browser non deve riprovare
        event = {
            "tipo": data.kind[:20],
            "messaggio": redact(data.message)[:300],
            "file": _clean_path(data.source),
            "riga": max(0, int(data.line or 0)),
            "pagina": _clean_path(data.page),
            "versione": data.release[:20],
            "browser": data.browser[:40],
            "alle": datetime.now(timezone.utc).isoformat(),
        }
        _recent.append(event)
        key = f'{event["messaggio"][:120]}|{event["file"]}|{event["riga"]}'
        entry = _counts.pop(key, None) or {"messaggio": event["messaggio"][:160], "file": event["file"],
                                             "riga": event["riga"], "volte": 0, "pagine": []}
        entry["volte"] += 1
        entry["ultima"] = event["alle"]
        if event["pagina"] and event["pagina"] not in entry["pagine"] and len(entry["pagine"]) < 5:
            entry["pagine"].append(event["pagina"])
        _counts[key] = entry
        while len(_counts) > 300:
            _counts.popitem(last=False)
        return Response(status_code=204)
