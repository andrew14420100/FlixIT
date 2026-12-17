"""Diritti Premium oltre la riproduzione: accesso anticipato e download Bunny.

Regole approvate da Andrea (15 dicembre 2026):
- Base 4,99 €: fino a 720p, 1 dispositivo, 1 pubblicità, niente download.
- Pro 7,99 €: fino a 1080p, 2 dispositivi, niente pubblicità, download 1080p.
- Unlimited 11,99 €: fino a 4K, dispositivi illimitati, niente pubblicità,
  download fino a 4K e accesso anticipato di 24 ore ai nuovi contenuti.
- Free: fino a 720p, 2 pubblicità, niente download.
- Admin/co-admin: esenti da tutto.

Accesso anticipato: vale per le prime ``FLIXIT_EARLY_ACCESS_HOURS`` ore
(default 24, 0 = spento) dalla data di aggiunta della sorgente
(``created_at`` in ``torrent_sources``), ma solo per contenuti aggiunti dopo
l'attivazione della funzione: l'istante di attivazione è salvato una sola
volta in ``app_settings`` (chiave ``early_access_since``) al primo avvio con
questo codice, così i titoli già in catalogo non vengono mai bloccati a
posteriori. ``FLIXIT_EARLY_ACCESS_SINCE`` (ISO 8601) forza quell'istante.

Download: i file MP4 di Bunny Stream (MP4 Fallback) esistono solo se la
libreria ha «Enable MP4 Fallback» attivo PRIMA del caricamento (o dopo
re-encode con originale conservato) e arrivano al massimo a 1080p; il 4K
richiede ``play_2160p.mp4`` (solo librerie con la sola risoluzione 2160p)
oppure il file ``original`` (Keep Original Files + Early-Play). Qui si
costruiscono solo gli URL candidati entro il tetto del piano: la chiave API
Bunny non lascia mai il server. Se la pull zone ha la token authentication
attiva, ``FLIXIT_BUNNY_CDN_TOKEN_KEY`` firma gli URL (Advanced, HS256).

L'URL Bunny non arriva mai al browser (niente link da copiare, niente
HLS/.m3u8): il POST autenticato restituisce solo un percorso backend con
token firmato, monouso e breve; il GET su quel percorso fa lo streaming del
file MP4/originale con ``Content-Disposition: attachment``, così Chrome
scarica da solo anche per file da diversi GB (niente blob in memoria).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import quote, urlparse

from services import devices as device_rules

EARLY_SETTING_KEY = "early_access_since"
BUNNY_HOST_RE = re.compile(r"[a-z0-9-]+\.b-cdn\.net")
BUNNY_PLAYLIST_RE = re.compile(r"^/([0-9a-fA-F-]{36})/playlist\.m3u8$")


def parse_dt(value) -> Optional[datetime]:
    if not value:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    try:
        parsed = datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
    except Exception:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def early_hours() -> float:
    try:
        return max(0.0, float(os.environ.get("FLIXIT_EARLY_ACCESS_HOURS", "24")))
    except ValueError:
        return 24.0


def resolve_early_since(db, create: bool = False) -> Optional[datetime]:
    """Istante di attivazione dell'accesso anticipato (vedi docstring)."""
    forced = parse_dt(os.environ.get("FLIXIT_EARLY_ACCESS_SINCE"))
    if forced:
        return forced
    if db is None:
        return None
    try:
        settings = db["app_settings"]
        doc = settings.find_one({"key": EARLY_SETTING_KEY}, {"_id": 0})
        since = parse_dt((doc or {}).get("value"))
        if since or not create:
            return since
        now = datetime.now(timezone.utc)
        settings.update_one(
            {"key": EARLY_SETTING_KEY},
            {"$setOnInsert": {"key": EARLY_SETTING_KEY, "value": now.isoformat(),
                              "updatedAt": now.isoformat()}},
            upsert=True,
        )
        doc = settings.find_one({"key": EARLY_SETTING_KEY}, {"_id": 0})
        return parse_dt((doc or {}).get("value")) or now
    except Exception:
        return None


def early_window(added_at, now: Optional[datetime] = None,
                 since: Optional[datetime] = None,
                 hours: Optional[float] = None) -> Optional[dict]:
    """Finestra di accesso anticipato per una data di aggiunta, o None.

    None anche per contenuti senza data (vecchi/legacy) e per quelli aggiunti
    prima dell'attivazione: non si bloccano mai i vecchi titoli.
    """
    window_hours = early_hours() if hours is None else max(0.0, float(hours))
    added = parse_dt(added_at)
    if not window_hours or added is None:
        return None
    if since is not None and added < since:
        return None
    now = now or datetime.now(timezone.utc)
    available_at = added + timedelta(hours=window_hours)
    return {
        "active": now < available_at,
        "added_at": added.isoformat(),
        "available_at": available_at.isoformat(),
        "hours": window_hours,
    }


def earliest_added_at(rows) -> Optional[datetime]:
    """Data di prima aggiunta tra le sorgenti dello stesso film/episodio."""
    dates = [d for d in (parse_dt((row or {}).get("created_at")) for row in rows or []) if d]
    return min(dates) if dates else None


def early_state_for_rows(rows, user, plans=None, since: Optional[datetime] = None,
                         now: Optional[datetime] = None) -> Optional[dict]:
    """Stato accesso anticipato per un film/episodio, dal punto di vista utente."""
    window = early_window(earliest_added_at(rows), now=now, since=since)
    if not window or not window["active"]:
        return None
    allowed = device_rules.early_access_allowed(user, plans)
    return {
        **window,
        "locked": not allowed,
        "required_plan": "unlimited",
        "required_plan_label": "Unlimited",
    }


def optional_user(db, request) -> Optional[dict]:
    """Utente dal Bearer token se valido, altrimenti None (mai eccezioni)."""
    header = str((request.headers if request is not None else {}).get("Authorization") or "")
    if not header.startswith("Bearer "):
        return None
    token = header[7:].strip()
    if not token:
        return None
    try:
        import jwt

        payload = jwt.decode(
            token,
            __import__("secrets_config").require_jwt_secret(),
            algorithms=["HS256"],
        )
    except Exception:
        return None
    query = None
    if payload.get("user_id"):
        query = {"id": payload.get("user_id")}
    elif payload.get("email"):
        query = {"email": str(payload.get("email") or "").lower()}
    if not query:
        return None
    try:
        return db["users"].find_one(query, {"_id": 0, "password": 0})
    except Exception:
        return None


# ---------- download Bunny ----------

def bunny_video_ref(hls_url: str):
    """(host, guid) se l'URL è la playlist principale Bunny, altrimenti None."""
    parsed = urlparse(str(hls_url or ""))
    host = str(parsed.hostname or "").lower()
    match = BUNNY_PLAYLIST_RE.match(parsed.path or "")
    if parsed.scheme != "https" or not BUNNY_HOST_RE.fullmatch(host) or not match:
        return None
    return host, match.group(1)


def download_candidates(hls_url: str, max_height: Optional[int]) -> list:
    """URL MP4 candidati entro il tetto del piano, dal migliore in giù.

    ``max_height`` None = nessun tetto (admin): si prova comunque dal 4K.
    L'originale Bunny sta tra 2160p e 1440p: è l'unica via al vero 4K quando
    l'MP4 Fallback si ferma a 1080p, ma esiste solo con Keep Original Files
    ed è servito solo con Early-Play attivo.
    """
    ref = bunny_video_ref(hls_url)
    if not ref:
        return []
    host, guid = ref
    cap = int(max_height) if max_height else 2160
    ladder = [2160, 1440, 1080, 720, 480, 360, 240]
    out = []
    for height in ladder:
        if height > cap:
            continue
        out.append({
            "url": f"https://{host}/{guid}/play_{height}p.mp4",
            "height": height,
            "kind": "mp4",
            "label": "4K UHD" if height >= 2160 else f"{height}p",
        })
        if height == 2160 and cap >= 2160:
            out.append({
                "url": f"https://{host}/{guid}/original",
                "height": 2160,
                "kind": "original",
                "label": "4K UHD (originale)",
            })
    return out


def sign_bunny_url(url: str, key: str, expires: int) -> str:
    """Firma Advanced Token Authentication (HS256) di Bunny CDN.

    token = "HS256-" + base64url(HMAC-SHA256(key, path + expires))
    """
    path = urlparse(url).path
    digest = hmac.new(key.encode(), f"{path}{int(expires)}".encode(),
                      hashlib.sha256).digest()
    token = base64.urlsafe_b64encode(digest).decode().rstrip("=")
    separator = "&" if "?" in url else "?"
    return f"{url}{separator}token={quote('HS256-' + token)}&expires={int(expires)}"


def maybe_sign_bunny_url(url: str) -> tuple:
    """Firma l'URL se la chiave token è configurata; ritorna (url, expires|None)."""
    key = os.environ.get("FLIXIT_BUNNY_CDN_TOKEN_KEY", "").strip()
    if not key:
        return url, None
    try:
        ttl = int(os.environ.get("FLIXIT_BUNNY_DOWNLOAD_TOKEN_TTL_SECONDS", "43200"))
    except ValueError:
        ttl = 43200
    ttl = min(max(ttl, 3600), 7 * 24 * 3600)
    expires = int(time.time()) + ttl
    return sign_bunny_url(url, key, expires), expires


def download_filename(title: str, season=None, episode=None, label: str = "",
                      extension: str = "mp4") -> str:
    base = re.sub(r"[\\/:*?\"<>|]+", " ", str(title or "doveguardarlo")).strip()
    base = re.sub(r"\s+", " ", base)[:120] or "doveguardarlo"
    if season and episode:
        base += f" S{int(season):02d}E{int(episode):02d}"
    if label:
        clean = label.replace(" (originale)", "").replace("1440p", "2K")
        base += f" {clean}"
    ext = re.sub(r"[^a-z0-9]", "", str(extension or "mp4").lower()) or "mp4"
    return f"{base}.{ext}"


# ---------- token download monouso (mai URL Bunny al browser) ----------

DOWNLOAD_PURPOSE = "premium_download"
DOWNLOAD_FILE_PATH_PREFIX = "/api/premium/download/file/"
# Messaggio unico quando nessun play_*.mp4/original risponde: dice anche ad
# Andrea cosa attivare in Bunny, invece di un generico «riprova più tardi».
DOWNLOAD_NOT_READY_MESSAGE = (
    "Il file MP4 da scaricare non è ancora pronto per questo titolo: su "
    "Bunny manca la versione scaricabile (non viene mai consegnato il link "
    "HLS). Andrea: in Bunny Stream apri la libreria e attiva «Enable MP4 "
    "Fallback» e «Keep Original Files», poi ri-codifica (re-encode) il "
    "video; a codifica finita il download partirà da solo."
)
_BUNNY_FILE_RE = re.compile(
    r"^/([0-9a-fA-F-]{36})/(play_(2160|1440|1080|720|480|360|240)p\.mp4|original)$")
_RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")


def download_token_ttl_seconds() -> int:
    """Finestra per *iniziare* il download dal click (default 5 minuti)."""
    try:
        ttl = int(os.environ.get("FLIXIT_DOWNLOAD_TOKEN_TTL_SECONDS", "300"))
    except ValueError:
        ttl = 300
    return min(max(ttl, 60), 900)


def download_resume_seconds() -> int:
    """Finestra per riprendere (Range) lo stesso download già iniziato."""
    try:
        ttl = int(os.environ.get("FLIXIT_DOWNLOAD_RESUME_SECONDS", "21600"))
    except ValueError:
        ttl = 21600
    return min(max(ttl, 900), 24 * 3600)


def _download_signing_key() -> bytes:
    """Chiave derivata: il token download non vale come token di accesso."""
    secret = __import__("secrets_config").require_jwt_secret()
    return hmac.new(secret.encode(), b"flixit-premium-download-v1",
                    hashlib.sha256).digest()


def issue_download_token(jti: str, user_id: str, expires_at: datetime) -> str:
    """JWT firmato con soli jti/utente/scadenza: nessun URL né titolo dentro.

    I metadati (host/guid Bunny, file, piano) stanno solo nel database,
    indicizzati dal ``jti``: decodificare il token non rivela nulla.
    """
    import jwt

    return jwt.encode(
        {"jti": str(jti), "sub": str(user_id), "purpose": DOWNLOAD_PURPOSE,
         "exp": int(expires_at.timestamp())},
        _download_signing_key(), algorithm="HS256")


def verify_download_token(token: str, now: Optional[datetime] = None) -> Optional[dict]:
    """Payload se firma e scopo sono validi, altrimenti None.

    La scadenza per iniziare è controllata dal chiamante sul record DB,
    perché le riprese Range dello stesso download restano valide oltre
    l'``exp`` del token (vedi download_resume_seconds).
    """
    try:
        import jwt

        payload = jwt.decode(
            str(token or ""), _download_signing_key(), algorithms=["HS256"],
            options={"verify_exp": False})
    except Exception:
        return None
    if payload.get("purpose") != DOWNLOAD_PURPOSE or not payload.get("jti"):
        return None
    return payload


def bunny_file_url(host: str, guid: str, kind: str, height) -> Optional[str]:
    """Ricostruisce l'URL file Bunny da componenti validati, o None.

    Solo ``play_<altezza>p.mp4`` e ``original``: una playlist .m3u8 non può
    mai uscire da qui, anche con un record DB manomesso.
    """
    host = str(host or "").lower()
    guid = str(guid or "")
    if not BUNNY_HOST_RE.fullmatch(host) or not re.fullmatch(r"[0-9a-fA-F-]{36}", guid):
        return None
    if kind == "original":
        path = f"/{guid}/original"
    elif kind == "mp4" and int(height or 0) in (2160, 1440, 1080, 720, 480, 360, 240):
        path = f"/{guid}/play_{int(height)}p.mp4"
    else:
        return None
    if not _BUNNY_FILE_RE.match(path):
        return None
    return f"https://{host}{path}"


def is_downloadable_content_type(content_type: str) -> bool:
    """Vero per un file video, falso per playlist HLS/pagine di errore."""
    ctype = str(content_type or "").split(";")[0].strip().lower()
    if not ctype:
        return True  # Bunny a volte omette il tipo sull'originale
    if "mpegurl" in ctype or ctype in ("text/html", "application/json",
                                       "text/plain", "application/xml"):
        return False
    return (ctype.startswith("video/") or "matroska" in ctype
            or ctype in ("application/octet-stream", "binary/octet-stream"))


def download_extension(kind: str, content_type: str) -> str:
    ctype = str(content_type or "").lower()
    if kind == "original":
        if "matroska" in ctype:
            return "mkv"
        if "quicktime" in ctype:
            return "mov"
        if "webm" in ctype:
            return "webm"
    return "mp4"


def range_start(range_header: str) -> Optional[int]:
    """Inizio di un Range singolo; None se assente/suffisso/non valido.

    ``bytes=-N`` (suffisso) ritorna -1: è una continuazione, non un inizio.
    """
    match = _RANGE_RE.match(str(range_header or "").strip())
    if not match or (not match.group(1) and not match.group(2)):
        return None
    if not match.group(1):
        return -1
    return int(match.group(1))


def content_disposition(filename: str) -> str:
    """``attachment`` con nome UTF-8 e riserva ASCII per i vecchi browser."""
    name = re.sub(r"[\r\n\"]+", " ", str(filename or "doveguardarlo.mp4")).strip() \
        or "doveguardarlo.mp4"
    ascii_name = name.encode("ascii", "ignore").decode().strip() or "doveguardarlo.mp4"
    return (f'attachment; filename="{ascii_name}"; '
            f"filename*=UTF-8''{quote(name)}")
