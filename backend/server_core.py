# --- IMPORT LOCALI / SERVIZI ---
# from services.altri_servizi import ...
from fastapi import FastAPI, HTTPException, Depends, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, Field
from typing import Optional, List, Literal
from datetime import datetime, timezone, timedelta
import os
from pymongo import MongoClient, DESCENDING, ASCENDING
import logging
from dotenv import load_dotenv
import bcrypt
import jwt
import re
import httpx
import asyncio
import time
from services.bounded_cache import BoundedCache, json_weight
from services import devices as device_rules  # limite dispositivi Premium
from services import profile as profile_rules  # avatar catalogo + onboarding profilo
import random
import json
import ssl
import certifi
import player as _player  # native player: stream resolution (admin sources + public-domain fallback)
import premium as _premium  # roles, premium, plans, payments, premium pages


# Load environment variables
load_dotenv()

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="Dove Guardarlo API")

# CORS: il sito chiama /api dallo stesso dominio (proxy Cloudflare). Le chiamate da altri siti con
# credenziali non sono previste: prima «*» con allow_credentials accettava qualsiasi origine.
CORS_ORIGIN_REGEX = os.environ.get(
    "CORS_ORIGIN_REGEX",
    r"^https://((www\.)?doveguardarlo\.eu|[a-z0-9-]+\.flixit-a28\.pages\.dev|flixit-a28\.pages\.dev)$"
    r"|^http://(localhost|127\.0\.0\.1)(:\d+)?$",
)
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class RequestTiming:
    """Registra le richieste lente e gli errori 5xx per percorso (senza parametri né dati personali).
    Memoria fissa: ultime 100 richieste lente e un contatore per percorso."""

    SLOW_SECONDS = float(os.environ.get("SLOW_REQUEST_SECONDS", "2.5"))

    def __init__(self, app):
        from collections import deque
        self.app = app
        self.slow = deque(maxlen=100)
        self.errors: dict = {}
        self.total = 0

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        start = time.perf_counter()
        status = {"code": 500}

        async def wrapped_send(message):
            if message["type"] == "http.response.start":
                status["code"] = message["status"]
            await send(message)

        try:
            await self.app(scope, receive, wrapped_send)
        finally:
            self.total += 1
            elapsed = time.perf_counter() - start
            route = scope.get("route")
            path = getattr(route, "path", None) or scope.get("path", "")[:80]
            if status["code"] >= 500:
                key = f'{scope.get("method")} {path} {status["code"]}'
                if key in self.errors or len(self.errors) < 200:
                    self.errors[key] = self.errors.get(key, 0) + 1
            if elapsed >= self.SLOW_SECONDS:
                self.slow.append({"percorso": f'{scope.get("method")} {path}', "secondi": round(elapsed, 2),
                                  "stato": status["code"], "alle": datetime.now(timezone.utc).isoformat()})
                logger.warning("richiesta lenta: %s %s %.1f s (stato %s)", scope.get("method"), path, elapsed, status["code"])


app.add_middleware(RequestTiming)

# GZip for JSON APIs (row payloads shrink ~4-5x); media proxied segments are never compressed.
from starlette.middleware.gzip import GZipMiddleware  # noqa: E402


class SelectiveGZip:
    def __init__(self, app):
        self.app = app
        self.gzip = GZipMiddleware(app, minimum_size=1024)

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope.get("path", "").startswith("/api/proxy"):
            await self.app(scope, receive, send)
        else:
            await self.gzip(scope, receive, send)


app.add_middleware(SelectiveGZip)

# MongoDB Connection
MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017").strip().strip('"').strip("'")
DB_NAME = os.environ.get("DB_NAME", "netflix_clone")

# TMDB Configuration
from secrets_config import install_log_redaction, require_jwt_secret, tmdb_api_key  # noqa: E402
install_log_redaction()
TMDB_API_KEY = tmdb_api_key()  # solo da variabile d'ambiente: nessun valore nel codice
# Sovrascrivibile solo per le prove isolate (TMDB finto); in produzione resta l'API ufficiale.
TMDB_BASE_URL = os.environ.get("TMDB_BASE_URL", "https://api.themoviedb.org/3")

def _mask_mongo_url(url: str) -> str:
    """Hide the password in a Mongo URL before logging it."""
    import re as _re
    return _re.sub(r"(mongodb(?:\+srv)?://[^:/@]+):[^@]*@", r"\1:****@", url)


logger.info(f"Connecting to MongoDB: {_mask_mongo_url(MONGO_URL)}, DB: {DB_NAME}")

# Connect to MongoDB - handle both local and Atlas connections
try:
    if "mongodb+srv" in MONGO_URL or "mongodb.net" in MONGO_URL:
        # Atlas connection - try with SSL
        try:
            client = MongoClient(
                MONGO_URL,
                tls=True,
                tlsCAFile=certifi.where(),
                serverSelectionTimeoutMS=30000,
                connectTimeoutMS=30000
            )
            client.admin.command('ping')
            logger.info("Connected to MongoDB Atlas with certifi")
        except Exception as first_err:
            logger.error(f"MongoDB Atlas (certifi) failed: {first_err}")
            client = MongoClient(
                MONGO_URL,
                tls=True,
                tlsAllowInvalidCertificates=True,
                tlsAllowInvalidHostnames=True,
                serverSelectionTimeoutMS=30000,
                connectTimeoutMS=30000
            )
            client.admin.command('ping')
            logger.info("Connected to MongoDB Atlas with tlsInsecure")
    else:
        # Local MongoDB - simple connection
        client = MongoClient(MONGO_URL, serverSelectionTimeoutMS=5000)
        client.admin.command('ping')
        logger.info("Connected to local MongoDB")
except Exception as e:
    logger.error(f"MongoDB connection failed: {e}")
    if "mongodb+srv" in MONGO_URL or "mongodb.net" in MONGO_URL:
        # On a hosted server there is no local MongoDB: stop with the real Atlas error.
        raise RuntimeError(f"MongoDB Atlas connection failed: {type(e).__name__}: {e}") from None
    # Fallback to local
    client = MongoClient("mongodb://localhost:27017", serverSelectionTimeoutMS=5000)
    logger.info("Fallback to local MongoDB")
db = client[DB_NAME]

# Collections
user_lists = db["user_lists"]
user_likes = db["user_likes"]
contents = db["contents"]
hero_settings = db["hero_settings"]
sections = db["sections"]
admin_logs = db["admin_logs"]
admin_users = db["admin_users"]
menu_items = db["menu_items"]
users = db["users"]
tv_seasons = db["tv_seasons"]
tv_episodes = db["tv_episodes"]
user_ratings = db["user_ratings"]
content_views = db["content_views"]  # Track views for Top 10
watch_progress = db["watch_progress"]  # Track watch progress per user

# JWT Configuration
JWT_SECRET = require_jwt_secret()  # il backend non parte senza una chiave robusta
JWT_ALGORITHM = "HS256"
JWT_EXPIRATION_HOURS = 24

security = HTTPBearer()

# Create indexes
contents.create_index("tmdbId", unique=True)
contents.create_index([("release_date", DESCENDING)])
contents.create_index([("popularity", DESCENDING)])
contents.create_index([("vote_average", DESCENDING)])
contents.create_index([("createdAt", DESCENDING)])
contents.create_index("type")
admin_users.create_index("email", unique=True)
menu_items.create_index("order")
tv_seasons.create_index([("tmdbId", 1), ("season_number", 1)], unique=True)
tv_episodes.create_index([("tmdbId", 1), ("season_number", 1), ("episode_number", 1)], unique=True)
watch_progress.create_index([("user_id", 1), ("tmdb_id", 1)], unique=True)
watch_progress.create_index([("user_id", 1), ("updated_at", DESCENDING)])
# Hot lookups from the detail page / Top 10 / settings (small collections but read on every request)
user_lists.create_index([("user_id", 1), ("media_type", 1), ("media_id", 1)])
user_ratings.create_index([("user_id", 1), ("media_type", 1), ("media_id", 1)])
user_likes.create_index([("user_id", 1), ("media_type", 1), ("media_id", 1)])
content_views.create_index([("views", DESCENDING)])
db["app_settings"].create_index("key", unique=True)
sections.create_index("order")

# =====================
# MODELS
# =====================

class MenuItem(BaseModel):
    id: Optional[str] = None
    name: str
    path: str
    order: int = 1
    active: bool = True

class MenuItemUpdate(BaseModel):
    name: Optional[str] = None
    path: Optional[str] = None
    order: Optional[int] = None
    active: Optional[bool] = None

class ListItem(BaseModel):
    user_id: str
    media_id: int
    media_type: str
    title: Optional[str] = None
    poster_path: Optional[str] = None
    backdrop_path: Optional[str] = None

class LikeItem(BaseModel):
    user_id: str
    media_id: int
    media_type: str

class AdminLogin(BaseModel):
    email: str
    password: str
    otp: str = ""

class ContentCreate(BaseModel):
    tmdbId: int
    type: Literal["movie", "tv"]
    available: bool = True
    availableSeason: Optional[int] = None

class ContentUpdate(BaseModel):
    available: Optional[bool] = None
    availableSeason: Optional[int] = None

class HeroUpdate(BaseModel):
    contentId: str
    mediaType: Optional[Literal["movie", "tv"]] = "tv"
    customTitle: Optional[str] = None
    customDescription: Optional[str] = None
    customBackdrop: Optional[str] = None
    seasonLabel: Optional[str] = None

class SectionCreate(BaseModel):
    name: str
    apiString: str
    mediaType: Literal["movie", "tv"]
    active: bool = True
    order: int = 0

class SectionUpdate(BaseModel):
    active: Optional[bool] = None
    order: Optional[int] = None

class RatingItem(BaseModel):
    user_id: str
    media_id: int
    media_type: str
    rating: int

# =====================
# HELPER FUNCTIONS
# =====================

def sanitize_string(s: str) -> str:
    """Sanitize string to prevent XSS"""
    if not s:
        return s
    return re.sub(r'<[^>]*>', '', s)

def _decode_token_user(credentials: HTTPAuthorizationCredentials) -> dict:
    """Decode a JWT and load the user from the single `users` collection (no email hardcoding)."""
    try:
        payload = jwt.decode(credentials.credentials, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")
    query = {"id": payload["user_id"]} if payload.get("user_id") else ({"email": payload.get("email", "").lower()} if payload.get("email") else None)
    if not query:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = users.find_one(query, {"_id": 0, "password": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    # Sessioni revocate (cambio password, «esci da tutti i dispositivi», intervento admin).
    if int(payload.get("sv") or 0) != int(user.get("session_version") or 0):
        raise HTTPException(status_code=401, detail="Sessione scaduta, accedi di nuovo")
    if user.get("banned"):
        raise HTTPException(status_code=403, detail={"code": "banned", "message": "Account sospeso", "reason": user.get("ban_reason") or ""})
    # Dispositivo rimosso dalla pagina Account: la sua sessione non vale più.
    # I token senza claim "dev" (emessi prima del limite dispositivi) restano validi.
    if payload.get("dev") and not device_rules.device_still_registered(db, user, payload["dev"]):
        raise HTTPException(status_code=401, detail={"code": "device_removed", "message": "Questo dispositivo è stato disconnesso dall'account. Accedi di nuovo."})
    changed_at = user.get("password_changed_at")
    if changed_at and payload.get("iat") and datetime.fromisoformat(changed_at).timestamp() > float(payload["iat"]) + 1:
        raise HTTPException(status_code=401, detail="Sessione scaduta, accedi di nuovo")
    return user


def require_role(*roles, allow_password_reset: bool = False):
    """Unico punto di autorizzazione per i ruoli. Per il pannello admin controlla anche il
    permesso della rotta (services/admin_permissions) e la verifica in due passaggi obbligatoria."""
    def dep(request: Request, credentials: HTTPAuthorizationCredentials = Depends(security)):
        user = _decode_token_user(credentials)
        if user.get("role", "user") not in roles:
            raise HTTPException(status_code=403, detail="Permessi insufficienti")
        # Un amministratore con la password da cambiare (account creati con una password
        # provvisoria o reimpostati) non usa il pannello finché non ne sceglie una sua:
        # il cambio passa da /api/auth/profile, che resta accessibile.
        if user.get("must_reset_password") and not allow_password_reset:
            raise HTTPException(status_code=403, detail={"code": "password_reset_required", "message": "Cambia la password prima di usare il pannello admin"})
        path = request.url.path
        if path.startswith("/api/admin/") and user.get("role") in ("admin", "superadmin"):
            if (not allow_password_reset and account_security.get_settings()["require_admin_2fa"]
                    and not account_security.mfa_enabled(user)):
                raise HTTPException(status_code=403, detail={"code": "mfa_required", "message": "Attiva la verifica in due passaggi per usare il pannello"})
            authorize_admin(user, path, request.method)
        return user
    return dep


get_current_admin = require_role("admin", "superadmin")
get_current_superadmin = require_role("superadmin")

def log_admin_action(action: str, content_id: Optional[str] = None, metadata: Optional[dict] = None):
    """Registro attività admin: chi (dal token della richiesta), da dove, cosa."""
    from services.security import current_actor, current_ip
    actor = current_actor.get() or {}
    admin_logs.insert_one({
        "action": action,
        "contentId": content_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "metadata": metadata or {},
        "actor_id": actor.get("id"),
        "actor_email": actor.get("email"),
        "ip": current_ip.get() or None,
    })

# Anime genre IDs to exclude (Animation genre often contains anime)
# We exclude content that is primarily Japanese animation
ANIME_GENRE_ID = 16  # Animation genre
EXCLUDED_ORIGIN_COUNTRIES = ["JP"]  # Japan

def is_anime_content(item: dict) -> bool:
    """
    Check if content is anime based on:
    - Genre ID 16 (Animation) + origin country JP
    - Original language 'ja' (Japanese) + Animation genre
    """
    genre_ids = item.get("genre_ids", [])
    origin_country = item.get("origin_country", [])
    original_language = item.get("original_language", "")
    
    # If it has Animation genre AND is from Japan, likely anime
    if ANIME_GENRE_ID in genre_ids:
        if any(country in EXCLUDED_ORIGIN_COUNTRIES for country in origin_country):
            return True
        if original_language == "ja":
            return True
    
    return False

TMDB_CACHE_TTL = timedelta(hours=1)
TMDB_STALE_TTL = timedelta(hours=12)  # stale-if-error: keep serving old data while TMDB is unreachable
# Budget in byte stimati (vedi services/bounded_cache.py). Prima: 4000 risposte complete senza limite di peso,
# che con i crawler SEO arrivavano a centinaia di MiB e facevano chiudere il processo per memoria esaurita.
TMDB_CACHE_MAX_BYTES = int(os.environ.get("TMDB_CACHE_MAX_MB", "48")) * 1024 * 1024
TMDB_CACHE_MAX = 3000
_tmdb_cache = BoundedCache("tmdb", TMDB_CACHE_MAX_BYTES, TMDB_CACHE_MAX, ttl=TMDB_STALE_TTL.total_seconds())
_tmdb_inflight: dict = {}  # coalesce identical concurrent TMDB requests into one upstream call
_tmdb_client: Optional[httpx.AsyncClient] = None
_tmdb_semaphore = asyncio.Semaphore(16)
# Priorità: i lavori in background (avvio, snapshot della home, cataloghi, aggiornamenti) passano da un
# limite più stretto, così non occupano tutti i posti verso TMDB mentre un utente aspetta una pagina.
# Misurato in CI: nei primi ~100 s dopo un avvio righe, ricerca e archivio attendevano fino a 27 s.
import contextvars  # noqa: E402
TMDB_PRIORITY = contextvars.ContextVar("tmdb_priority", default="user")
_tmdb_bg_semaphore = asyncio.Semaphore(4)


def run_in_background_priority() -> None:
    """Da chiamare all'inizio di un task di servizio: lui e i task che crea usano la corsia lenta."""
    TMDB_PRIORITY.set("background")
# Circuit breaker: dopo errori consecutivi di rete/5xx non si insiste su TMDB per qualche secondo;
# si servono le copie in cache (anche scadute) e le richieste non restano appese.
_tmdb_breaker = {"failures": 0, "open_until": 0.0}
TMDB_BREAKER_THRESHOLD = 8
TMDB_BREAKER_COOLDOWN = 15.0


def tmdb_client() -> httpx.AsyncClient:
    """Shared keep-alive client: avoids a TLS handshake per TMDB call."""
    global _tmdb_client
    if _tmdb_client is None or _tmdb_client.is_closed:
        _tmdb_client = httpx.AsyncClient(
            timeout=httpx.Timeout(10.0, connect=4.0, pool=5.0),
            limits=httpx.Limits(max_connections=32, max_keepalive_connections=16, keepalive_expiry=60.0),
        )
    return _tmdb_client


def tmdb_breaker_open() -> bool:
    return time.monotonic() < _tmdb_breaker["open_until"]


def _tmdb_result(ok: bool) -> None:
    if ok:
        _tmdb_breaker["failures"] = 0
        return
    _tmdb_breaker["failures"] += 1
    if _tmdb_breaker["failures"] >= TMDB_BREAKER_THRESHOLD:
        _tmdb_breaker["open_until"] = time.monotonic() + TMDB_BREAKER_COOLDOWN
        _tmdb_breaker["failures"] = 0
        logger.warning("TMDB: troppi errori consecutivi, pausa di %.0f s", TMDB_BREAKER_COOLDOWN)


class TMDBUnavailable(httpx.TransportError):
    """Il circuit breaker è aperto: TMDB non viene contattato per qualche secondo."""


async def _tmdb_get(endpoint: str, params: dict, headers: dict):
    if tmdb_breaker_open():
        raise TMDBUnavailable("circuit breaker aperto")
    last_exc = None
    background = TMDB_PRIORITY.get() == "background"
    for attempt in range(2):
        try:
            if background:
                async with _tmdb_bg_semaphore, _tmdb_semaphore:
                    response = await tmdb_client().get(f"{TMDB_BASE_URL}{endpoint}", params=params, headers=headers)
            else:
                async with _tmdb_semaphore:
                    response = await tmdb_client().get(f"{TMDB_BASE_URL}{endpoint}", params=params, headers=headers)
            _tmdb_result(response.status_code < 500 and response.status_code != 429)
            return response
        except httpx.HTTPError as e:  # transport/timeout: one quick retry
            last_exc = e
            _tmdb_result(False)
            if attempt == 0 and not tmdb_breaker_open():
                await asyncio.sleep(0.3)
            else:
                break
    raise last_exc


async def fetch_tmdb_data(endpoint: str, params: dict = None, cache: bool = True) -> dict:
    """Fetch data from TMDB API (1h in-memory cache, request coalescing, retry, stale-if-error). Never raises.

    cache=False: la risposta non entra nella cache condivisa (es. SEO con crediti completi, chiesta
    una volta da un crawler e poi ridotta a pochi KB dal chiamante)."""
    if params is None:
        params = {}
    params["language"] = "it-IT"
    cache_key = (endpoint, tuple(sorted((k, str(v)) for k, v in params.items())))
    entry = _tmdb_cache.get_entry(cache_key)
    age = time.monotonic() - entry[0] if entry else None
    if entry and age < TMDB_CACHE_TTL.total_seconds():
        return entry[1]
    stale = entry[1] if entry else None
    priority = TMDB_PRIORITY.get()
    pending = _tmdb_inflight.get(cache_key)
    # Un utente non si accoda a una richiesta identica partita da un lavoro in background (corsia lenta):
    # ne fa una propria. Il contrario va bene: il lavoro in background riusa quella dell'utente.
    if pending is not None and not (priority == "user" and getattr(pending, "_dg_priority", "user") == "background"):
        return await asyncio.shield(pending)

    async def _load():
        headers = {}
        q = dict(params)
        if TMDB_API_KEY.startswith("eyJ"):
            headers["Authorization"] = f"Bearer {TMDB_API_KEY}"
        else:
            q["api_key"] = TMDB_API_KEY
        try:
            response = await _tmdb_get(endpoint, q, headers)
        except httpx.HTTPError as e:
            logger.warning(f"TMDB unreachable for {endpoint}: {e.__class__.__name__}")
            return stale
        if response.status_code == 200:
            try:
                data = response.json()
            except ValueError:
                logger.warning(f"TMDB: risposta non JSON per {endpoint}")
                return stale
            if cache:
                _tmdb_cache.set(cache_key, data, json_weight(len(response.content)))
            return data
        if response.status_code != 404:
            logger.error(f"TMDB API error: {response.status_code} for {endpoint}")
        return stale

    task = asyncio.ensure_future(_load())
    task._dg_priority = priority
    _tmdb_inflight[cache_key] = task
    try:
        # shield: se il client che ha avviato la richiesta si disconnette, gli altri in attesa la ricevono comunque.
        return await asyncio.shield(task)
    finally:
        if task.done():
            if _tmdb_inflight.get(cache_key) is task:
                _tmdb_inflight.pop(cache_key, None)
        else:
            task.add_done_callback(lambda t, k=cache_key: _tmdb_inflight.pop(k, None) if _tmdb_inflight.get(k) is t else None)


# ---- Response cache for hot public endpoints (TTL + stale-while-revalidate) ----
RESPONSE_CACHE_TTL = timedelta(minutes=10)
RESPONSE_STALE_TTL = timedelta(hours=3)
_response_cache = BoundedCache("risposte", int(os.environ.get("RESPONSE_CACHE_MAX_MB", "24")) * 1024 * 1024, 1500,
                               ttl=RESPONSE_STALE_TTL.total_seconds())
_response_refreshing: set = set()
_RESPONSE_REFRESH_LIMIT = asyncio.Semaphore(3)


def clear_response_cache() -> None:
    _response_cache.clear()


def cached_response(ttl: timedelta = RESPONSE_CACHE_TTL):
    """Cache a dict-returning endpoint by (name, kwargs). Fresh hits return instantly; stale hits are
    returned immediately while a single background refresh recomputes the entry (no user waits)."""
    import functools

    def deco(fn):
        @functools.wraps(fn)
        async def wrapper(*args, **kwargs):
            key = (fn.__name__, tuple(sorted((k, str(v)) for k, v in kwargs.items())))
            entry = _response_cache.get_entry(key)
            if entry:
                age = time.monotonic() - entry[0]
                old = entry[1]
                if age < ttl.total_seconds():
                    return old
                if age < RESPONSE_STALE_TTL.total_seconds():
                    if key not in _response_refreshing:
                        _response_refreshing.add(key)

                        async def refresh():
                            run_in_background_priority()
                            try:
                                async with _RESPONSE_REFRESH_LIMIT:
                                    data = await fn(*args, **kwargs)
                                if data and (not isinstance(data, dict) or data.get("items") or not (isinstance(old, dict) and old.get("items"))):
                                    _response_cache.set(key, data)
                            except Exception as e:
                                logger.warning(f"background refresh failed for {fn.__name__}: {e}")
                            finally:
                                _response_refreshing.discard(key)
                        asyncio.ensure_future(refresh())
                    return old
            hit = entry[1] if entry else None
            data = await fn(*args, **kwargs)
            if data and not (isinstance(data, dict) and "items" in data and not data["items"] and hit):
                _response_cache.set(key, data)
            elif hit:
                return hit
            return data
        return wrapper
    return deco

# =====================
# MEDIA ASSETS - uniform extraction pipeline (titled backdrop, logo, trailer, runtime, certification)
# =====================
media_assets = db["media_assets"]
media_assets.create_index([("type", 1), ("tmdbId", 1)], unique=True)
ASSETS_TTL_HOURS = 24 * 14
# Se TMDB non aveva ancora il logo (titoli nuovi), si ricontrolla molto prima.
ASSETS_MISSING_LOGO_TTL_HOURS = 6
_assets_semaphore = asyncio.Semaphore(8)
_assets_bg_semaphore = asyncio.Semaphore(3)

US_MOVIE_CERT = {"G": "T", "PG": "7+", "PG-13": "13+", "R": "16+", "NC-17": "18+"}
US_TV_CERT = {"TV-Y": "T", "TV-Y7": "7+", "TV-G": "T", "TV-PG": "12+", "TV-14": "14+", "TV-MA": "18+"}
IT_CERT = {"T": "T", "6+": "6+", "12+": "12+", "14+": "14+", "16+": "16+", "18+": "18+", "VM14": "14+", "VM18": "18+"}


def _lang_rank(lang: Optional[str]) -> int:
    return {"it": 0, "en": 1}.get(lang or "", 2)


def _pick_certification(media_type: str, data: dict) -> Optional[str]:
    if media_type == "movie":
        results = (data.get("release_dates") or {}).get("results") or []
        by_country = {r.get("iso_3166_1"): r for r in results}
        for country, mapping in (("IT", IT_CERT), ("US", US_MOVIE_CERT)):
            for rd in (by_country.get(country) or {}).get("release_dates") or []:
                cert = (rd.get("certification") or "").strip()
                if cert in mapping:
                    return mapping[cert]
    else:
        results = (data.get("content_ratings") or {}).get("results") or []
        by_country = {r.get("iso_3166_1"): r.get("rating") for r in results}
        for country, mapping in (("IT", IT_CERT), ("US", US_TV_CERT)):
            cert = (by_country.get(country) or "").strip()
            if cert in mapping:
                return mapping[cert]
    return None


def _pick_logo(logos: Optional[list]) -> Optional[str]:
    if not logos:
        return None
    ranked = sorted(logos, key=lambda l: (
        _lang_rank(l.get("iso_639_1")),
        0 if (l.get("file_path") or "").endswith(".png") else 1,
        -(l.get("vote_average") or 0),
    ))
    return ranked[0].get("file_path")


def _pick_titled_backdrop(backdrops: Optional[list]) -> Optional[str]:
    cands = [b for b in (backdrops or []) if b.get("iso_639_1") in ("it", "en")]
    if not cands:
        return None
    cands.sort(key=lambda b: (_lang_rank(b.get("iso_639_1")), -(b.get("vote_average") or 0), -(b.get("vote_count") or 0)))
    return cands[0].get("file_path")


def _pick_trailer(videos: Optional[list]) -> Optional[str]:
    yt = [v for v in (videos or []) if v.get("site") == "YouTube" and v.get("key")]
    if not yt:
        return None
    yt.sort(key=lambda v: (
        _lang_rank(v.get("iso_639_1")),
        {"Trailer": 0, "Teaser": 1}.get(v.get("type"), 2),
        0 if v.get("official") else 1,
    ))
    return yt[0].get("key")


async def get_media_assets(media_type: str, tmdb_id: int, force: bool = False) -> Optional[dict]:
    media_type = "tv" if media_type == "tv" else "movie"
    # Le letture e scritture MongoDB (sincrone) vanno in un thread: nelle righe sono 24 per richiesta
    # e con Atlas bloccavano il ciclo degli eventi per tutte le altre richieste.
    cached = await asyncio.to_thread(media_assets.find_one, {"type": media_type, "tmdbId": tmdb_id}, {"_id": 0})
    if cached and not force:
        fetched_at = cached.get("fetched_at")
        ttl = ASSETS_TTL_HOURS if cached.get("logo_path") else ASSETS_MISSING_LOGO_TTL_HOURS
        if fetched_at and datetime.fromisoformat(fetched_at) > datetime.now(timezone.utc) - timedelta(hours=ttl):
            return cached
    extra = "release_dates" if media_type == "movie" else "content_ratings"
    lane = _assets_bg_semaphore if TMDB_PRIORITY.get() == "background" else _assets_semaphore
    async with lane:
        # Il risultato utile resta in MongoDB (media_assets): la scheda con immagini e video non serve in RAM.
        data = await fetch_tmdb_data(f"/{media_type}/{tmdb_id}", {
            "append_to_response": f"images,videos,{extra}",
            "include_image_language": "it,en,null",
            "include_video_language": "it,en,null",
        }, cache=False)
    if not data:
        return cached
    images = data.get("images") or {}
    runtime = data.get("runtime")
    if media_type == "tv":
        ert = data.get("episode_run_time") or []
        runtime = ert[0] if ert else None
    doc = {
        "type": media_type,
        "tmdbId": tmdb_id,
        "title": data.get("title") or data.get("name"),
        "release_date": data.get("release_date") or data.get("first_air_date"),
        "backdrop_path": data.get("backdrop_path"),
        "poster_path": data.get("poster_path"),
        "titled_backdrop_path": _pick_titled_backdrop(images.get("backdrops")),
        "logo_path": _pick_logo(images.get("logos")),
        "trailer_key": _pick_trailer((data.get("videos") or {}).get("results")),
        "runtime": runtime,
        "number_of_seasons": data.get("number_of_seasons"),
        "certification": _pick_certification(media_type, data) or ("18+" if data.get("adult") else None),
        "genre_ids": [g["id"] for g in data.get("genres") or []],
        "fetched_at": datetime.now(timezone.utc).isoformat(),
    }
    await asyncio.to_thread(media_assets.update_one, {"type": media_type, "tmdbId": tmdb_id}, {"$set": doc}, upsert=True)
    return doc


ASSET_FIELDS = ("titled_backdrop_path", "logo_path", "trailer_key", "runtime", "number_of_seasons", "certification")


async def enrich_items(items: list) -> list:
    """Attach uniform media assets to every list item (cached, concurrent)."""
    async def one(item):
        try:
            assets = await get_media_assets(item.get("type", "movie"), item["tmdbId"])
        except Exception as e:
            logger.warning(f"Media assets failed for {item.get('tmdbId')}: {e}")
            assets = None
        for f in ASSET_FIELDS:
            item[f] = (assets or {}).get(f)
        if not item.get("backdrop_path") and assets:
            item["backdrop_path"] = assets.get("backdrop_path")
    await asyncio.gather(*(one(i) for i in items if i.get("tmdbId")))
    return items


@app.get("/api/public/media-assets/{media_type}/{tmdb_id}")
async def get_public_media_assets(media_type: str, tmdb_id: int):
    """Uniform media assets for a title: titled backdrop, logo, trailer key, runtime, certification."""
    assets = await get_media_assets(media_type, tmdb_id)
    if not assets:
        raise HTTPException(status_code=404, detail="Content not found")
    return assets


# =====================
# =====================



# =====================
# =====================
app_settings = db["app_settings"]
BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"


_settings_memo: dict = {}
_SETTINGS_MEMO_TTL = 30.0


def get_setting(key: str, default=None):
    import time
    hit = _settings_memo.get(key)
    if hit and time.monotonic() - hit[0] < _SETTINGS_MEMO_TTL:
        return hit[1] if hit[1] is not None else default
    doc = app_settings.find_one({"key": key}, {"_id": 0})
    value = doc.get("value", default) if doc else None
    _settings_memo[key] = (time.monotonic(), value)
    return value if value is not None else default


def set_setting(key: str, value):
    _settings_memo.pop(key, None)
    app_settings.update_one({"key": key}, {"$set": {"key": key, "value": value, "updatedAt": datetime.now(timezone.utc).isoformat()}}, upsert=True)


async def refresh_catalog(force: bool = False) -> dict:
    """Il catalogo arriva solo da TMDB: non c'e' un elenco esterno da sincronizzare."""
    return {"movie": 0, "tv": 0}


# First-seen timestamp per catalog id -> powers the "Data di aggiunta" ordering of the Archive




def is_listed(media_type: str, tmdb_id: int) -> bool:
    """Ogni titolo TMDB (non anime) fa parte del catalogo."""
    return True


async def filter_available(items: list, limit: int = 24) -> list:
    return [i for i in items if i][:limit]


async def fetch_tmdb_pages(endpoint: str, params: dict, pages: int = 2) -> Optional[dict]:
    """Fetch N consecutive TMDB pages so rows stay full after the vixsrc filter."""
    start = int(params.get("page", 1) or 1)
    first = start * pages - (pages - 1)
    results = await asyncio.gather(*(fetch_tmdb_data(endpoint, {**params, "page": first + i}) for i in range(pages)))
    merged, seen = [], set()
    for data in results:
        for item in (data or {}).get("results") or []:
            if item.get("id") not in seen:
                seen.add(item.get("id"))
                merged.append(item)
    return {"results": merged} if merged else None


class AvailabilityRequest(BaseModel):
    items: List[dict]


@app.post("/api/public/availability")
async def check_availability(req: AvailabilityRequest):
    """Quali titoli mostrare negli elenchi (ricerca, griglie, simili): solo quelli già usciti su
    una piattaforma ufficiale in Italia. I titoli «In arrivo!» non usciti restano fuori: si aprono
    dalla loro fila, la cui pagina di dettaglio usa l'endpoint singolo qui sotto."""
    wanted = []
    for it in req.items[:200]:
        try:
            tid = int(it.get("id") or it.get("tmdbId"))
        except (TypeError, ValueError):
            continue
        wanted.append(("tv" if it.get("type") == "tv" else "movie", tid))
    index = globals().get("italian_index")

    async def verdict(kind, tid):
        if index is None:
            return True
        try:
            doc = await asyncio.wait_for(index.get(kind, tid), timeout=8)
        except Exception:
            return None
        if not doc or doc.get("transient"):
            return None
        return doc.get("ok") is not False

    results = await asyncio.gather(*(verdict(k, i) for k, i in wanted))
    available = [{"type": k, "id": i} for (k, i), ok in zip(wanted, results) if ok is True]
    unavailable = [{"type": k, "id": i} for (k, i), ok in zip(wanted, results) if ok is False]
    return {"available": available, "unavailable": unavailable, "catalog_loaded": True}


@app.get("/api/public/availability/{media_type}/{tmdb_id}")
async def check_single_availability(media_type: str, tmdb_id: int):
    return {"available": True, "catalog_loaded": True}


# =====================
# =====================










@app.get("/api/public/trailer/{media_type}/{tmdb_id}")
async def get_public_trailer(media_type: str, tmdb_id: int):
    """Trailer per hover/hero: video ufficiale indicato da TMDB."""
    assets = await get_media_assets(media_type, tmdb_id)
    if not assets:
        raise HTTPException(status_code=404, detail="Content not found")
    return {"trailer_key": assets.get("trailer_key"), "source": "tmdb"}


class AppSettingsUpdate(BaseModel):
    model_config = {"extra": "ignore"}










@app.get("/api/admin/settings")
async def get_admin_settings(admin = Depends(get_current_admin)):
    return {"stream_sources": [], "catalog_source": "tmdb"}


@app.put("/api/admin/settings")
def update_admin_settings(data: AppSettingsUpdate, admin = Depends(get_current_admin)):
    return {"success": True}








@app.post("/api/admin/settings/refresh-catalog")
async def admin_refresh_catalog(admin = Depends(get_current_admin)):
    clear_response_cache()
    await warm_home_rows()
    log_admin_action("REFRESH_CATALOG")
    return {"success": True}


@app.on_event("startup")
async def _startup_catalog():
    async def loop():
        while True:
            try:
                await warm_home_rows()
            except Exception as e:
                logger.warning(f"home warmup error: {e}")
            await asyncio.sleep(6 * 3600)
    asyncio.create_task(loop())
    asyncio.create_task(memory_guard_loop())


async def warm_home_rows():
    """Pre-compute the first homepage rows so the very first visitor gets cached (instant) responses."""
    tasks = [get_homepage_trending(), get_homepage_latest(), get_top10()]
    for tpl in AVAILABLE_SECTIONS:
        if tpl["section_type"] == "genre" and len(tasks) < 9:
            tasks.append(get_tmdb_by_genre(genre_id=tpl["genre_id"], media_type="mixed", page=1, origin_country=tpl.get("origin_country")))
    await asyncio.gather(*tasks, return_exceptions=True)
    logger.info("home rows warmed (%d)", len(tasks))




async def check_listing(tmdb_id: int, content_type: str) -> dict:
    return {"available": True, "source_url": None, "checked_at": datetime.now(timezone.utc).isoformat()}


async def import_content_from_tmdb(tmdb_id: int, content_type: str, check_vixsrc: bool = True) -> dict:
    """Import content data from TMDB and optionally verify vixsrc availability"""
    endpoint = f"/{content_type}/{tmdb_id}"
    data = await fetch_tmdb_data(endpoint)
    
    if not data:
        return None
    
    now = datetime.now(timezone.utc).isoformat()
    
    # Check vixsrc availability if requested
    vixsrc_available = False
    vixsrc_url = None
    if check_vixsrc:
        vixsrc_status = await check_listing(tmdb_id, content_type)
        vixsrc_available = vixsrc_status["available"]
        vixsrc_url = vixsrc_status.get("source_url")
    
    content = {
        "tmdbId": tmdb_id,
        "type": content_type,
        "title": data.get("title") or data.get("name"),
        "original_title": data.get("original_title") or data.get("original_name"),
        "overview": data.get("overview"),
        "poster_path": data.get("poster_path"),
        "backdrop_path": data.get("backdrop_path"),
        "release_date": data.get("release_date") or data.get("first_air_date"),
        "vote_average": data.get("vote_average", 0),
        "vote_count": data.get("vote_count", 0),
        "popularity": data.get("popularity", 0),
        "genres": data.get("genres", []),
        "runtime": data.get("runtime"),
        "status": data.get("status"),
        "tagline": data.get("tagline"),
        "spoken_languages": data.get("spoken_languages", []),
        "production_companies": data.get("production_companies", []),
        "production_countries": data.get("production_countries", []),
        "available": vixsrc_available,
        "vixsrc_available": vixsrc_available,
        "vixsrc_url": vixsrc_url,
        "vixsrc_checked_at": now if check_vixsrc else None,
        "createdAt": now,
        "updatedAt": now
    }
    
    # For TV shows, add additional fields
    if content_type == "tv":
        content["number_of_seasons"] = data.get("number_of_seasons", 0)
        content["number_of_episodes"] = data.get("number_of_episodes", 0)
        content["episode_run_time"] = data.get("episode_run_time", [])
        content["in_production"] = data.get("in_production", False)
        content["networks"] = data.get("networks", [])
        content["created_by"] = data.get("created_by", [])
        content["seasons_info"] = data.get("seasons", [])
    
    return content

async def import_tv_seasons_episodes(tmdb_id: int) -> dict:
    """Import all seasons and episodes for a TV show from TMDB"""
    # First get TV show details to know number of seasons
    tv_data = await fetch_tmdb_data(f"/tv/{tmdb_id}")
    if not tv_data:
        return {"success": False, "error": "TV show not found"}
    
    seasons_imported = 0
    episodes_imported = 0
    
    seasons_list = tv_data.get("seasons", [])
    
    for season_info in seasons_list:
        season_number = season_info.get("season_number")
        if season_number is None or season_number == 0:  # Skip specials (season 0)
            continue
        
        # Fetch season details
        season_data = await fetch_tmdb_data(f"/tv/{tmdb_id}/season/{season_number}")
        if not season_data:
            continue
        
        # Save season
        season_doc = {
            "tmdbId": tmdb_id,
            "season_number": season_number,
            "name": season_data.get("name"),
            "overview": season_data.get("overview"),
            "poster_path": season_data.get("poster_path"),
            "air_date": season_data.get("air_date"),
            "episode_count": len(season_data.get("episodes", [])),
            "vote_average": season_data.get("vote_average", 0),
            "updatedAt": datetime.now(timezone.utc).isoformat()
        }
        
        tv_seasons.update_one(
            {"tmdbId": tmdb_id, "season_number": season_number},
            {"$set": season_doc},
            upsert=True
        )
        seasons_imported += 1
        
        # Save episodes
        for ep in season_data.get("episodes", []):
            episode_doc = {
                "tmdbId": tmdb_id,
                "season_number": season_number,
                "episode_number": ep.get("episode_number"),
                "name": ep.get("name"),
                "overview": ep.get("overview"),
                "still_path": ep.get("still_path"),
                "air_date": ep.get("air_date"),
                "runtime": ep.get("runtime"),
                "vote_average": ep.get("vote_average", 0),
                "vote_count": ep.get("vote_count", 0),
                "updatedAt": datetime.now(timezone.utc).isoformat()
            }
            
            tv_episodes.update_one(
                {"tmdbId": tmdb_id, "season_number": season_number, "episode_number": ep.get("episode_number")},
                {"$set": episode_doc},
                upsert=True
            )
            episodes_imported += 1
    
    return {
        "success": True,
        "seasons_imported": seasons_imported,
        "episodes_imported": episodes_imported
    }

def format_italian_date(date_str: str) -> str:
    """Convert date string to Italian format (es. 15 Gennaio 2024)"""
    if not date_str:
        return None
    
    try:
        date_obj = datetime.strptime(date_str, "%Y-%m-%d")
        months = {
            1: "Gennaio", 2: "Febbraio", 3: "Marzo", 4: "Aprile",
            5: "Maggio", 6: "Giugno", 7: "Luglio", 8: "Agosto",
            9: "Settembre", 10: "Ottobre", 11: "Novembre", 12: "Dicembre"
        }
        return f"{date_obj.day} {months[date_obj.month]} {date_obj.year}"
    except Exception:
        return date_str

def init_default_admin():
    """Migrate legacy admin_users into `users` with role, seed superadmins/plans/pages/menu (idempotent)."""
    import premium as _premium_seed
    _premium_seed.ctx["db"] = db
    _premium_seed.migrate(users, admin_users, menu_items, bcrypt)


def init_default_sections():
    """Seed the homepage rows once (trending, Top 10, latest, curated 'In arrivo'); always ensure the curated 'Novità' rows exist."""
    now = datetime.now(timezone.utc).isoformat()
    names = ["I titoli del momento", "Top 10 titoli oggi", "Aggiunti di recente"] if sections.count_documents({}) == 0 else []
    names += ["Novità · Appena usciti", "Nuove stagioni · Nuovi episodi"]
    for name in names:
        if sections.find_one({"name": name}):
            continue
        t = next((s for s in AVAILABLE_SECTIONS if s["name"] == name), None)
        if t:
            sections.insert_one({**t, "apiString": t["section_type"], "mediaType": t.get("media_type", "movie"), "visible": True, "active": True, "order": sections.count_documents({}), "createdAt": now, "updatedAt": now})

# Initialize defaults on startup
init_default_admin()

# Health Check
_PROCESS_STARTED = datetime.now(timezone.utc).isoformat()


@app.get("/api/health")
def health_check():
    """Liveness: il processo risponde. Resta leggero e senza dipendenze (lo usa Render per i riavvii)."""
    # commit: fornito da Render (RENDER_GIT_COMMIT); serve a verificare che frontend e backend siano allineati.
    return {"status": "healthy", "timestamp": datetime.now(timezone.utc).isoformat(),
            "commit": os.environ.get("RENDER_GIT_COMMIT", ""),
            # avvio del processo: se cambia senza una nuova distribuzione, il servizio è ripartito (crash o memoria).
            "avviato": _PROCESS_STARTED}


def process_rss_mib() -> Optional[float]:
    """Memoria residente del processo (Linux), senza dipendenze esterne."""
    try:
        with open("/proc/self/status") as fh:
            for line in fh:
                if line.startswith("VmRSS:"):
                    return round(int(line.split()[1]) / 1024, 1)
    except OSError:
        return None
    return None


MEMORY_SOFT_LIMIT_MIB = float(os.environ.get("MEMORY_SOFT_LIMIT_MIB", "380"))
_health_memo = {"at": 0.0, "data": None}
_memory_events = {"riduzioni": 0, "ultima": None}


def _db_ping() -> bool:
    try:
        client.admin.command("ping", maxTimeMS=1500)
        return True
    except Exception:
        return False


@app.get("/api/health/ready")
async def health_ready():
    """Readiness: database, TMDB e memoria. Risultato memorizzato 15 s, così il controllo non pesa."""
    now = time.monotonic()
    if _health_memo["data"] is None or now - _health_memo["at"] > 15:
        try:
            db_ok = await asyncio.wait_for(asyncio.to_thread(_db_ping), timeout=2.5)
        except asyncio.TimeoutError:
            db_ok = False
        rss = process_rss_mib()
        checks = {
            "database": "ok" if db_ok else "non raggiungibile",
            "tmdb": "in pausa dopo errori" if tmdb_breaker_open() else ("ok" if TMDB_API_KEY else "chiave mancante"),
            "memoria": "ok" if rss is None or rss < MEMORY_SOFT_LIMIT_MIB else "alta",
        }
        degraded = [k for k, v in checks.items() if v != "ok"]
        status = "unavailable" if not db_ok else ("degraded" if degraded else "ready")
        _health_memo.update(at=now, data={"status": status, "checks": checks, "rss_mib": rss,
                                          "timestamp": datetime.now(timezone.utc).isoformat()})
    data = _health_memo["data"]
    from fastapi.responses import JSONResponse
    return JSONResponse(data, status_code=503 if data["status"] == "unavailable" else 200,
                        headers={"Cache-Control": "no-store"})


@app.get("/api/admin/health/details")
async def health_details(admin=Depends(get_current_admin)):
    """Stato interno per il superadmin: cache (peso stimato, hit, espulsioni), memoria, TMDB, task attivi."""
    from services.bounded_cache import all_stats
    return {
        "rss_mib": process_rss_mib(), "soglia_mib": MEMORY_SOFT_LIMIT_MIB, "riduzioni_memoria": _memory_events,
        "cache": all_stats(), "tmdb_in_corso": len(_tmdb_inflight), "tmdb_pausa": tmdb_breaker_open(),
        "task_asyncio": len(asyncio.all_tasks()), "aggiornamenti_in_corso": len(_response_refreshing),
        "richieste": _timing().total if _timing() else None,
        "richieste_lente": list(_timing().slow)[-20:] if _timing() else [],
        "errori_5xx": dict(sorted(_timing().errors.items(), key=lambda kv: -kv[1])[:30]) if _timing() else {},
        "errori_browser": __import__("services.client_errors", fromlist=["stats"]).stats(),
    }


def _timing():
    """Istanza del middleware RequestTiming nella catena costruita da Starlette."""
    stack = getattr(app, "middleware_stack", None)
    while stack is not None:
        if isinstance(stack, RequestTiming):
            return stack
        stack = getattr(stack, "app", None)
    return None


async def memory_guard_loop():
    """Ogni minuto: rimuove le voci scadute e, se la memoria supera la soglia, alleggerisce le cache.
    Non riavvia nulla: evita di arrivare al limite di 512 MiB di Render Free."""
    import gc
    from services.bounded_cache import purge_all, _registry
    while True:
        await asyncio.sleep(60)
        try:
            purge_all()
            rss = process_rss_mib()
            if rss is not None and rss > MEMORY_SOFT_LIMIT_MIB:
                for cache in list(_registry.values()):
                    cache.shrink_to(0.5)
                gc.collect()
                _memory_events["riduzioni"] += 1
                _memory_events["ultima"] = datetime.now(timezone.utc).isoformat()
                logger.warning("memoria alta (%.0f MiB > %.0f): cache dimezzate, ora %.0f MiB",
                               rss, MEMORY_SOFT_LIMIT_MIB, process_rss_mib() or -1)
        except Exception as e:
            logger.warning("memory guard: %s", e.__class__.__name__)

# =====================
# ADMIN AUTH ENDPOINTS
# =====================

@app.post("/api/admin/login")
def admin_login(data: AdminLogin):
    """Accesso al pannello: stesso controllo degli utenti, solo per amministratori."""
    admin = account_security.authenticate(data.email, data.password, data.otp, admin_only=True)
    log_admin_action("LOGIN", metadata={"email": admin["email"], "role": admin["role"]})
    return {
        "token": issue_user_token(admin),
        "email": admin["email"],
        "role": admin["role"],
        "must_reset_password": bool(admin.get("must_reset_password")),
        "expiresIn": JWT_EXPIRATION_HOURS * 7 * 3600
    }

# Il profilo resta leggibile anche con la password da cambiare: il pannello lo usa per sapere
# chi è entrato e mostrare la finestra di cambio password, senza concedere altre azioni.
@app.get("/api/admin/me")
def get_admin_profile(admin = Depends(require_role("admin", "superadmin", allow_password_reset=True))):
    """Get current admin profile"""
    return _premium.attach_status(dict(admin))

# =====================
# CONTENT MANAGEMENT ENDPOINTS
# =====================

@app.post("/api/admin/contents")
async def create_content(data: ContentCreate, admin = Depends(get_current_admin)):
    """Add new content to managed list - imports from TMDB and verifies vixsrc availability"""
    existing = contents.find_one({"tmdbId": data.tmdbId})
    if existing:
        raise HTTPException(status_code=400, detail="Content already exists")
    
    # Import from TMDB and verify vixsrc
    content = await import_content_from_tmdb(data.tmdbId, data.type, check_vixsrc=True)
    if not content:
        raise HTTPException(status_code=404, detail="Content not found on TMDB")
    
    # Override available status if manually set
    if data.available is not None:
        content["available"] = data.available
    content["availableSeason"] = data.availableSeason
    
    result = contents.insert_one(content)
    
    # If TV show, import all seasons and episodes
    if data.type == "tv":
        import_result = await import_tv_seasons_episodes(data.tmdbId)
        logger.info(f"Imported TV show {data.tmdbId}: {import_result}")
    
    log_admin_action("CREATE_CONTENT", str(data.tmdbId), {
        "type": data.type,
        "vixsrc_available": content.get("vixsrc_available", False)
    })
    
    # Return without _id
    content.pop("_id", None)
    return {"success": True, "content": content, "vixsrc_available": content.get("vixsrc_available", False)}

def _admin_hidden_titles() -> dict:
    """Titoli che il controllo piattaforme ha escluso (italian_index ok=False), per tipo."""
    hidden = {"movie": [], "tv": []}
    try:
        for doc in db["italian_index"].find({"ok": False}, {"_id": 0, "type": 1, "tmdbId": 1}):
            kind = "tv" if doc.get("type") == "tv" else "movie"
            hidden[kind].append(doc.get("tmdbId"))
    except Exception as exc:
        logger.warning("catalogo: operazione non riuscita (%s)", exc.__class__.__name__)
    return hidden


@app.get("/api/admin/contents")
def get_contents(
    available: Optional[bool] = None,
    type: Optional[str] = None,
    search: Optional[str] = None,
    page: int = 1,
    limit: int = 20,
    sort_by: str = "createdAt",
    sort_order: str = "desc",
    include_unavailable: bool = False,
    admin = Depends(get_current_admin)
):
    """Get all managed contents with filters and sorting"""
    query = {}
    if available is not None:
        query["available"] = available
    if type:
        query["type"] = type
    if search:
        query["$or"] = [
            {"title": {"$regex": search, "$options": "i"}},
            {"original_title": {"$regex": search, "$options": "i"}}
        ]
    
    # Come nel sito: fuori i titoli non ancora usciti e quelli senza piattaforme italiane.
    if not include_unavailable:
        hidden = _admin_hidden_titles()
        today_iso = datetime.now(timezone.utc).date().isoformat()
        query.setdefault("$and", []).append({"$or": [
            {"release_date": {"$lte": today_iso}},
            {"release_date": {"$in": [None, ""]}},
            {"release_date": {"$exists": False}},
        ]})
        if hidden:
            query["$and"].append({"$nor": [
                {"type": kind, "tmdbId": {"$in": ids}} for kind, ids in hidden.items() if ids
            ] or [{"tmdbId": -1}]})

    total = contents.count_documents(query)
    skip = (page - 1) * limit
    
    sort_direction = DESCENDING if sort_order == "desc" else ASCENDING
    items = list(contents.find(query, {"_id": 0}).sort(sort_by, sort_direction).skip(skip).limit(limit))
    
    # Add formatted Italian date
    for item in items:
        item["release_date_it"] = format_italian_date(item.get("release_date"))
    
    return {
        "items": items,
        "total": total,
        "page": page,
        "totalPages": (total + limit - 1) // limit
    }

@app.get("/api/admin/contents/{tmdb_id}")
def get_content(tmdb_id: int, admin = Depends(get_current_admin)):
    """Get single content by TMDB ID"""
    content = contents.find_one({"tmdbId": tmdb_id}, {"_id": 0})
    if not content:
        raise HTTPException(status_code=404, detail="Content not found")
    content["release_date_it"] = format_italian_date(content.get("release_date"))
    return content

@app.put("/api/admin/contents/{tmdb_id}")
def update_content(tmdb_id: int, data: ContentUpdate, admin = Depends(get_current_admin)):
    """Update content availability or season"""
    content = contents.find_one({"tmdbId": tmdb_id})
    if not content:
        raise HTTPException(status_code=404, detail="Content not found")
    
    update_data = {"updatedAt": datetime.now(timezone.utc).isoformat()}
    if data.available is not None:
        update_data["available"] = data.available
    if data.availableSeason is not None:
        update_data["availableSeason"] = data.availableSeason
    
    contents.update_one({"tmdbId": tmdb_id}, {"$set": update_data})
    log_admin_action("UPDATE_CONTENT", str(tmdb_id), update_data)
    
    return {"success": True}

@app.delete("/api/admin/contents/{tmdb_id}")
def delete_content(tmdb_id: int, admin = Depends(get_current_admin)):
    """Delete content from managed list"""
    result = contents.delete_one({"tmdbId": tmdb_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Content not found")
    
    # Also delete associated seasons and episodes
    tv_seasons.delete_many({"tmdbId": tmdb_id})
    tv_episodes.delete_many({"tmdbId": tmdb_id})
    
    log_admin_action("DELETE_CONTENT", str(tmdb_id))
    
    return {"success": True}

# ---- Native player: admin-managed stream sources (.m3u8 / .mp4) ----



@app.post("/api/admin/contents/{tmdb_id}/refresh")
async def refresh_content(tmdb_id: int, admin = Depends(get_current_admin)):
    """Refresh content data from TMDB and re-check vixsrc availability"""
    existing = contents.find_one({"tmdbId": tmdb_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Content not found")
    
    content = await import_content_from_tmdb(tmdb_id, existing["type"], check_vixsrc=True)
    if not content:
        raise HTTPException(status_code=404, detail="Content not found on TMDB")
    
    # Keep local fields but update vixsrc status
    content["availableSeason"] = existing.get("availableSeason")
    content["createdAt"] = existing.get("createdAt")
    
    contents.update_one({"tmdbId": tmdb_id}, {"$set": content})
    
    # Refresh seasons/episodes for TV shows
    if existing["type"] == "tv":
        await import_tv_seasons_episodes(tmdb_id)
    
    log_admin_action("REFRESH_CONTENT", str(tmdb_id))
    
    return {"success": True, "vixsrc_available": content.get("vixsrc_available", False)}


@app.post("/api/admin/import-from-tmdb")
async def import_trending_from_tmdb(
    content_type: str = "movie",
    category: str = "popular",
    page: int = 1,
    verify_vixsrc: bool = False,
    admin = Depends(get_current_admin)
):
    """
    Import trending/popular content from TMDB and verify availability on vixsrc.to
    Categories: popular, top_rated, trending, now_playing (movies), on_the_air (tv)
    """
    # Fetch from TMDB based on category
    if category == "trending":
        endpoint = f"/trending/{content_type}/week"
    elif category == "now_playing" and content_type == "movie":
        endpoint = "/movie/now_playing"
    elif category == "on_the_air" and content_type == "tv":
        endpoint = "/tv/on_the_air"
    else:
        endpoint = f"/{content_type}/{category}"
    
    tmdb_data = await fetch_tmdb_data(endpoint, {"page": page})
    if not tmdb_data or "results" not in tmdb_data:
        raise HTTPException(status_code=500, detail="Failed to fetch from TMDB")
    
    imported = 0
    available_on_vixsrc = 0
    skipped = 0
    results = []
    
    for item in tmdb_data["results"][:20]:  # Limit to 20 per request
        tmdb_id = item.get("id")
        media_type = item.get("media_type", content_type)
        
        # Skip if already exists
        existing = contents.find_one({"tmdbId": tmdb_id})
        if existing:
            skipped += 1
            continue
        
        # Import with vixsrc check
        content = await import_content_from_tmdb(tmdb_id, media_type, check_vixsrc=verify_vixsrc)
        if not content:
            continue
        
        # Only save if available on vixsrc (or if verify_vixsrc is False)
        if not verify_vixsrc or content.get("vixsrc_available", False):
            try:
                contents.insert_one(content)
                imported += 1
                if content.get("vixsrc_available"):
                    available_on_vixsrc += 1
                
                # Import seasons/episodes for TV
                if media_type == "tv":
                    await import_tv_seasons_episodes(tmdb_id)
                
                results.append({
                    "tmdbId": tmdb_id,
                    "title": content.get("title"),
                    "type": media_type,
                    "vixsrc_available": content.get("vixsrc_available", False)
                })
            except Exception as e:
                logger.error(f"Error importing {tmdb_id}: {e}")
    
    log_admin_action("IMPORT_FROM_TMDB", metadata={
        "category": category,
        "content_type": content_type,
        "imported": imported,
        "available_on_vixsrc": available_on_vixsrc
    })
    
    return {
        "success": True,
        "imported": imported,
        "available_on_vixsrc": available_on_vixsrc,
        "skipped": skipped,
        "results": results
    }


@app.post("/api/admin/cleanup")
async def cleanup_database(admin = Depends(get_current_admin)):
    """Clean up and reimport all content from database"""
    # Get all existing content IDs
    existing_ids = list(contents.find({}, {"tmdbId": 1, "type": 1, "_id": 0}))
    
    # Clear all data
    contents.delete_many({})
    tv_seasons.delete_many({})
    tv_episodes.delete_many({})
    
    # Reimport everything
    reimported = 0
    for item in existing_ids:
        try:
            content = await import_content_from_tmdb(item["tmdbId"], item["type"])
            if content:
                content["available"] = True
                contents.insert_one(content)
                
                if item["type"] == "tv":
                    await import_tv_seasons_episodes(item["tmdbId"])
                
                reimported += 1
        except Exception as e:
            logger.error(f"Error reimporting {item['tmdbId']}: {e}")
    
    log_admin_action("CLEANUP_DATABASE", metadata={"reimported": reimported})
    
    return {"success": True, "reimported": reimported, "total": len(existing_ids)}

# =====================
# HERO MANAGEMENT ENDPOINTS
# =====================

@app.get("/api/admin/hero/suggestions")
async def admin_hero_suggestions(admin = Depends(get_current_admin)):
    """Idee per la hero: titoli molto attesi/popolari, già usciti e disponibili in Italia."""
    year = datetime.now(timezone.utc).year
    today = datetime.now(timezone.utc).date().isoformat()

    async def collect(endpoint, params, media_type, reason, limit=8):
        data = await fetch_tmdb_data(endpoint, params) or {}
        items = []
        for item in (data.get("results") or [])[:30]:
            kind = item.get("media_type") or media_type
            if kind not in ("movie", "tv") or not item.get("backdrop_path"):
                continue
            date = item.get("release_date") or item.get("first_air_date") or ""
            if date and date > today:
                continue
            items.append({
                "tmdbId": item.get("id"),
                "id": item.get("id"),
                "type": kind,
                "media_type": kind,
                "title": item.get("title") or item.get("name"),
                "overview": item.get("overview") or "",
                "poster_path": item.get("poster_path"),
                "backdrop_path": item.get("backdrop_path"),
                "release_date": date,
                "vote_average": round(float(item.get("vote_average") or 0), 1),
                "vote_count": item.get("vote_count") or 0,
                "popularity": round(float(item.get("popularity") or 0)),
                "reason": reason,
            })
        try:
            items = await filter_available(items, limit=len(items) or 1)
        except Exception as exc:
            logger.warning("catalogo: operazione non riuscita (%s)", exc.__class__.__name__)
        return items[:limit]

    groups = [
        ("anno", "I più attesi dell'anno, già usciti", "Uscito nel " + str(year) + " e tra i più cercati",
         "/discover/movie", {"primary_release_year": year, "sort_by": "popularity.desc", "vote_count.gte": 50}, "movie"),
        ("tendenza", "Di tendenza questa settimana", "Tra i titoli più visti e cercati di questi giorni",
         "/trending/all/week", {}, "movie"),
        ("serie", "Serie del momento", "Serie con nuove puntate o appena uscite",
         "/trending/tv/week", {}, "tv"),
        ("voti", "I più apprezzati dell'anno", "Voti alti da molti spettatori",
         "/discover/movie", {"primary_release_year": year, "sort_by": "vote_average.desc", "vote_count.gte": 300}, "movie"),
    ]
    results = await asyncio.gather(*[
        collect(endpoint, {**params, "page": 1}, media_type, reason)
        for (_key, _label, reason, endpoint, params, media_type) in groups
    ])
    out = []
    for (key, label, reason, *_rest), items in zip(groups, results):
        out.append({"key": key, "label": label, "hint": reason, "items": items})

    best = None
    for group in out[:2]:
        for item in group["items"]:
            if best is None or item["popularity"] > best["popularity"]:
                best = item
    return {"year": year, "recommended": best, "groups": out}


@app.get("/api/admin/hero")
def get_hero(admin = Depends(get_current_admin)):
    """Get current hero settings"""
    from fastapi.responses import JSONResponse
    
    hero = hero_settings.find_one({}, {"_id": 0})
    return JSONResponse(
        content=hero if hero else {},
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
            "Expires": "0"
        }
    )

@app.put("/api/admin/hero")
def update_hero(data: HeroUpdate, admin = Depends(get_current_admin)):
    """Update hero section"""
    hero_data = {
        "contentId": sanitize_string(data.contentId),
        "mediaType": data.mediaType,
        "customTitle": sanitize_string(data.customTitle) if data.customTitle else None,
        "customDescription": sanitize_string(data.customDescription) if data.customDescription else None,
        "customBackdrop": data.customBackdrop,
        "seasonLabel": sanitize_string(data.seasonLabel) if data.seasonLabel else None,
        "updatedAt": datetime.now(timezone.utc).isoformat()
    }
    
    hero_settings.update_one({}, {"$set": hero_data}, upsert=True)
    log_admin_action("UPDATE_HERO", data.contentId, {"mediaType": data.mediaType})
    
    return {"success": True, "hero": hero_data}

# =====================
# SECTIONS MANAGEMENT ENDPOINTS
# =====================

class SectionCreateFull(BaseModel):
    name: str
    section_type: str = "popular"
    media_type: str = "movie"
    visible: bool = True
    order: int = 0

class SectionUpdateFull(BaseModel):
    name: Optional[str] = None
    section_type: Optional[str] = None
    media_type: Optional[str] = None
    visible: Optional[bool] = None
    order: Optional[int] = None

@app.get("/api/admin/sections")
def get_sections(admin = Depends(get_current_admin)):
    """Get all sections (senza «In arrivo» / «Al cinema»: titoli non presenti sulle piattaforme)"""
    items = [
        s for s in sections.find({}, {"_id": 0}).sort("order", 1)
        if s.get("section_type") not in ("upcoming", "now_playing")
    ]
    for i, item in enumerate(items):
        item["id"] = item.get("name", f"section_{i}")
    return {"sections": items, "items": items}

@app.post("/api/admin/sections")
def create_section(data: SectionCreateFull, admin = Depends(get_current_admin)):
    """Create new section"""
    existing = sections.find_one({"name": data.name})
    if existing:
        raise HTTPException(status_code=400, detail="Section with this name already exists")
    
    now = datetime.now(timezone.utc).isoformat()
    section = {
        "name": data.name,
        "section_type": data.section_type,
        "apiString": data.section_type,
        "media_type": data.media_type,
        "mediaType": data.media_type,
        "visible": data.visible,
        "active": data.visible,
        "order": data.order,
        "createdAt": now,
        "updatedAt": now
    }
    sections.insert_one(section)
    clear_response_cache()  # le sezioni pubbliche si aggiornano subito
    
    log_admin_action("CREATE_SECTION", data.name, {"section_type": data.section_type})
    
    section["id"] = data.name
    section.pop("_id", None)
    return section

@app.put("/api/admin/sections/reorder")
def reorder_sections(orders: List[dict], admin = Depends(get_current_admin)):
    """Reorder all sections"""
    for item in orders:
        section_id = item.get("id") or item.get("name")
        sections.update_one(
            {"name": section_id},
            {"$set": {"order": item["order"], "updatedAt": datetime.now(timezone.utc).isoformat()}}
        )
    
    clear_response_cache()  # le sezioni pubbliche si aggiornano subito
    log_admin_action("REORDER_SECTIONS")
    return {"success": True}

@app.put("/api/admin/sections/{section_id}")
def update_section(section_id: str, data: SectionUpdateFull, admin = Depends(get_current_admin)):
    """Update section by id/name"""
    existing = sections.find_one({"name": section_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Section not found")
    
    update_data = {"updatedAt": datetime.now(timezone.utc).isoformat()}
    if data.name is not None:
        update_data["name"] = data.name
    if data.section_type is not None:
        update_data["section_type"] = data.section_type
        update_data["apiString"] = data.section_type
    if data.media_type is not None:
        update_data["media_type"] = data.media_type
        update_data["mediaType"] = data.media_type
    if data.visible is not None:
        update_data["visible"] = data.visible
        update_data["active"] = data.visible
    if data.order is not None:
        update_data["order"] = data.order
    
    sections.update_one({"name": section_id}, {"$set": update_data})
    clear_response_cache()  # le sezioni pubbliche si aggiornano subito
    log_admin_action("UPDATE_SECTION", section_id, update_data)
    
    updated = sections.find_one({"name": data.name if data.name else section_id}, {"_id": 0})
    updated["id"] = updated["name"]
    return updated

@app.delete("/api/admin/sections/{section_id}")
def delete_section(section_id: str, admin = Depends(get_current_admin)):
    """Delete section by id/name"""
    result = sections.delete_one({"name": section_id})
    clear_response_cache()  # le sezioni pubbliche si aggiornano subito
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Section not found")
    
    log_admin_action("DELETE_SECTION", section_id)
    return {"success": True}

# =====================
# MENU MANAGEMENT ENDPOINTS
# =====================

class MenuItemCreate(BaseModel):
    name: str
    path: str = ""
    order: int = 0
    active: bool = True

@app.get("/api/admin/menu")
def get_menu_items(admin = Depends(get_current_admin)):
    """Get all menu items"""
    items = list(menu_items.find({}, {"_id": 0}).sort("order", 1))
    return {"items": items}

@app.post("/api/admin/menu")
def create_menu_item(data: MenuItemCreate, admin = Depends(get_current_admin)):
    """Create new menu item"""
    import uuid
    now = datetime.now(timezone.utc).isoformat()
    item = {
        "id": str(uuid.uuid4())[:8],
        "name": data.name,
        "path": data.path,
        "order": data.order,
        "active": data.active,
        "createdAt": now,
        "updatedAt": now
    }
    menu_items.insert_one(item)
    
    log_admin_action("CREATE_MENU_ITEM", item["id"], {"name": data.name})
    
    item.pop("_id", None)
    return item

class MenuReorderItem(BaseModel):
    id: str
    order: int

class MenuReorderRequest(BaseModel):
    items: List[MenuReorderItem]

@app.put("/api/admin/menu/reorder")
def reorder_menu_items(request: MenuReorderRequest, admin = Depends(get_current_admin)):
    """Reorder menu items"""
    for item in request.items:
        menu_items.update_one(
            {"id": item.id},
            {"$set": {"order": item.order, "updatedAt": datetime.now(timezone.utc).isoformat()}}
        )
    
    log_admin_action("REORDER_MENU")
    return {"success": True}

@app.put("/api/admin/menu/{item_id}")
def update_menu_item(item_id: str, data: MenuItemUpdate, admin = Depends(get_current_admin)):
    """Update menu item"""
    existing = menu_items.find_one({"id": item_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Menu item not found")
    
    update_data = {"updatedAt": datetime.now(timezone.utc).isoformat()}
    for field in ["name", "path", "order", "active"]:
        value = getattr(data, field, None)
        if value is not None:
            update_data[field] = value
    
    menu_items.update_one({"id": item_id}, {"$set": update_data})
    log_admin_action("UPDATE_MENU_ITEM", item_id, update_data)
    
    updated = menu_items.find_one({"id": item_id}, {"_id": 0})
    return updated

@app.delete("/api/admin/menu/{item_id}")
def delete_menu_item(item_id: str, admin = Depends(get_current_admin)):
    """Delete menu item"""
    result = menu_items.delete_one({"id": item_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Menu item not found")
    
    log_admin_action("DELETE_MENU_ITEM", item_id)
    return {"success": True}

@app.get("/api/public/menu")
def get_public_menu():
    """Get visible menu items for public frontend"""
    items = list(menu_items.find({"active": True}, {"_id": 0}).sort("order", 1))
    return {"items": items}

@app.get("/api/public/sections")
def get_public_sections():
    """Get active sections for public frontend homepage"""
    items = [
        s for s in sections.find({"active": True}, {"_id": 0}).sort("order", 1)
        if s.get("section_type") not in ("upcoming", "now_playing")
    ]
    for i, item in enumerate(items):
        item["id"] = item.get("name", f"section_{i}")
    return {"sections": items}

# Predefined section templates for admin
# Movie genre id <-> TV genre id equivalents (TMDB uses different ids for some genres)
MOVIE_TO_TV_GENRE = {28: 10759, 12: 10759, 878: 10765, 14: 10765, 10752: 10768, 10751: 10751,
                     16: 16, 35: 35, 80: 80, 99: 99, 18: 18, 9648: 9648, 37: 37}
TV_TO_MOVIE_GENRE = {10759: 28, 10765: 878, 10768: 10752, 10762: 10751, 10751: 10751,
                     16: 16, 35: 35, 80: 80, 99: 99, 18: 18, 9648: 9648, 37: 37}
TV_ONLY_GENRES = {10764, 10766, 10767, 10763, 10770}


def genre_pair(genre_id: int):
    """Return (movie_genre_id, tv_genre_id) for a mixed row; None when a side has no equivalent."""
    if genre_id in TV_ONLY_GENRES:
        return None, genre_id
    if genre_id in MOVIE_TO_TV_GENRE:
        return genre_id, MOVIE_TO_TV_GENRE[genre_id]
    if genre_id in TV_TO_MOVIE_GENRE:
        return TV_TO_MOVIE_GENRE[genre_id], genre_id
    return genre_id, None


AVAILABLE_SECTIONS = [
    {"name": "I titoli del momento", "section_type": "trending", "media_type": "mixed", "description": "Contenuti di tendenza"},
    {"name": "Aggiunti di recente", "section_type": "latest", "media_type": "mixed", "description": "Ultimi contenuti aggiunti"},
    {"name": "Top 10 titoli oggi", "section_type": "top10", "media_type": "mixed", "description": "I 10 titoli più visti oggi"},
    {"name": "Novità · Appena usciti", "section_type": "new_releases", "media_type": "movie", "description": "Film curati da In Arrivo appena usciti"},
    {"name": "Nuove stagioni · Nuovi episodi", "section_type": "new_seasons", "media_type": "tv", "description": "Serie curate da In Arrivo appena uscite"},
    {"name": "Animazione", "section_type": "genre", "media_type": "mixed", "genre_id": 16, "description": "Film e serie di animazione"},
    {"name": "Azione", "section_type": "genre", "media_type": "mixed", "genre_id": 28, "description": "Azione e avventura, film e serie"},
    {"name": "Avventura", "section_type": "genre", "media_type": "mixed", "genre_id": 12, "description": "Avventure epiche"},
    {"name": "Commedia", "section_type": "genre", "media_type": "mixed", "genre_id": 35, "description": "Risate garantite"},
    {"name": "Crime", "section_type": "genre", "media_type": "mixed", "genre_id": 80, "description": "Crimini e investigazioni"},
    {"name": "Dramma", "section_type": "genre", "media_type": "mixed", "genre_id": 18, "description": "Storie drammatiche"},
    {"name": "Mistero", "section_type": "genre", "media_type": "mixed", "genre_id": 9648, "description": "Misteri e intrighi"},
    {"name": "Thriller", "section_type": "genre", "media_type": "mixed", "genre_id": 53, "description": "Suspense e tensione"},
    {"name": "Horror", "section_type": "genre", "media_type": "mixed", "genre_id": 27, "description": "Film dell'orrore"},
    {"name": "Fantascienza", "section_type": "genre", "media_type": "mixed", "genre_id": 878, "description": "Mondi futuristici, film e serie"},
    {"name": "Fantasy", "section_type": "genre", "media_type": "mixed", "genre_id": 14, "description": "Mondi fantastici, film e serie"},
    {"name": "Famiglia", "section_type": "genre", "media_type": "mixed", "genre_id": 10751, "description": "Per tutta la famiglia"},
    {"name": "Romance", "section_type": "genre", "media_type": "mixed", "genre_id": 10749, "description": "Storie d'amore"},
    {"name": "Guerra", "section_type": "genre", "media_type": "mixed", "genre_id": 10752, "description": "Guerra e politica, film e serie"},
    {"name": "Storia", "section_type": "genre", "media_type": "mixed", "genre_id": 36, "description": "Fatti storici"},
    {"name": "Western", "section_type": "genre", "media_type": "mixed", "genre_id": 37, "description": "Il selvaggio West"},
    {"name": "Musica", "section_type": "genre", "media_type": "mixed", "genre_id": 10402, "description": "Film e serie musicali"},
    {"name": "Documentario", "section_type": "genre", "media_type": "mixed", "genre_id": 99, "description": "Documentari"},
    {"name": "Korean drama", "section_type": "genre", "media_type": "mixed", "genre_id": 18, "description": "K-Drama coreani", "origin_country": "KR"},
    {"name": "Reality", "section_type": "genre", "media_type": "mixed", "genre_id": 10764, "description": "Reality show"},
    {"name": "Soap", "section_type": "genre", "media_type": "mixed", "genre_id": 10766, "description": "Soap opera"},
]

init_default_sections()


@app.get("/api/admin/available-sections")
def get_available_sections(admin = Depends(get_current_admin)):
    """Get list of predefined sections that admin can add"""
    existing_names = set(s["name"] for s in sections.find({}, {"name": 1, "_id": 0}))
    available = [s for s in AVAILABLE_SECTIONS if s["name"] not in existing_names]
    return {"available": available, "all": AVAILABLE_SECTIONS}

@app.get("/api/public/available-sections")
def get_public_available_sections():
    """Predefined section templates (used by the homepage infinite feed)."""
    return {"sections": [s for s in AVAILABLE_SECTIONS if s.get("section_type") not in ("upcoming", "now_playing")]}

class AddPredefinedSection(BaseModel):
    name: str
    order: Optional[int] = None

@app.post("/api/admin/sections/add-predefined")
def add_predefined_section(data: AddPredefinedSection, admin = Depends(get_current_admin)):
    """Add a predefined section by name"""
    template = next((s for s in AVAILABLE_SECTIONS if s["name"] == data.name), None)
    if not template:
        raise HTTPException(status_code=400, detail=f"Section '{data.name}' not found in available sections")

    existing = sections.find_one({"name": data.name})
    if existing:
        raise HTTPException(status_code=400, detail=f"Section '{data.name}' already exists")

    max_order = sections.find_one({}, sort=[("order", -1)])
    next_order = (max_order.get("order", 0) + 1) if max_order else 0

    now = datetime.now(timezone.utc).isoformat()
    section = {
        "name": template["name"],
        "section_type": template["section_type"],
        "apiString": template["section_type"],
        "media_type": template["media_type"],
        "mediaType": template["media_type"],
        "genre_id": template.get("genre_id"),
        "origin_country": template.get("origin_country"),
        "visible": True,
        "active": True,
        "order": data.order if data.order is not None else next_order,
        "createdAt": now,
        "updatedAt": now,
    }
    sections.insert_one(section)
    clear_response_cache()  # le sezioni pubbliche si aggiornano subito
    section.pop("_id", None)
    section["id"] = template["name"]
    log_admin_action("ADD_PREDEFINED_SECTION", template["name"])
    return section

@app.get("/api/public/tmdb/genre/{genre_id}/{media_type}")
@cached_response()
async def get_tmdb_by_genre(genre_id: int, media_type: str = "movie", page: int = 1, origin_country: Optional[str] = None):
    """Get content by genre from TMDB. media_type 'mixed' merges movies and TV shows in one row."""
    def base_params(gid):
        p = {"with_genres": gid, "page": page, "sort_by": "popularity.desc"}
        if origin_country:
            p["with_origin_country"] = origin_country
        return p

    if media_type == "mixed":
        movie_gid, tv_gid = genre_pair(genre_id)
        # Pool = most popular (3 pages) + most recent (1 page) for each side, then a daily-seeded shuffle:
        # every genre row shows a different, mixed selection that changes once a day.
        today_iso = datetime.now(timezone.utc).date().isoformat()

        def recent_params(gid, side):
            field = "primary_release_date" if side == "movie" else "first_air_date"
            return {**base_params(gid), "sort_by": f"{field}.desc", "vote_count.gte": 30, f"{field}.lte": today_iso}

        tasks = []
        if movie_gid:
            tasks += [("movie", fetch_tmdb_pages("/discover/movie", base_params(movie_gid), pages=3)), ("movie", fetch_tmdb_data("/discover/movie", recent_params(movie_gid, "movie")))]
        if tv_gid:
            tasks += [("tv", fetch_tmdb_pages("/discover/tv", base_params(tv_gid), pages=3)), ("tv", fetch_tmdb_data("/discover/tv", recent_params(tv_gid, "tv")))]
        results = await asyncio.gather(*(t[1] for t in tasks))
        sources = list(zip((t[0] for t in tasks), results))
    else:
        endpoint = "/discover/tv" if media_type == "tv" else "/discover/movie"
        sources = [(media_type, await fetch_tmdb_pages(endpoint, base_params(genre_id)))]

    items, seen = [], set()
    for mtype, data in sources:
        for item in (data or {}).get("results") or []:
            if is_anime_content(item) or (mtype, item.get("id")) in seen:
                continue
            seen.add((mtype, item.get("id")))
            items.append({
                "tmdbId": item.get("id"),
                "type": mtype,
                "title": item.get("title") or item.get("name"),
                "overview": item.get("overview"),
                "poster_path": item.get("poster_path"),
                "backdrop_path": item.get("backdrop_path"),
                "release_date": item.get("release_date") or item.get("first_air_date"),
                "vote_average": item.get("vote_average", 0),
                "popularity": item.get("popularity", 0),
                "genre_ids": item.get("genre_ids", []),
            })
    if media_type == "mixed":
        items = await filter_available(items, limit=500)
        daily = random.Random(f"{datetime.now(timezone.utc).date()}-{genre_id}-{origin_country or ''}")
        daily.shuffle(items)
        items = items[:24]
    else:
        items = await filter_available(items)
    return {"items": await enrich_items(items), "total": len(items)}




# =====================
# USER ACCOUNT ENDPOINTS
# =====================

users.create_index("email", unique=True)

class UserRegister(BaseModel):
    email: str
    password: str
    name: str = ""

class UserLogin(BaseModel):
    email: str
    password: str
    otp: str = ""

class UserUpdate(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None
    password: Optional[str] = None
    current_password: Optional[str] = None
    profileImage: Optional[str] = None
    profile_setup_completed: Optional[bool] = None

def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Verify JWT token and return user (any role)"""
    user = _decode_token_user(credentials)
    users.update_one({"id": user["id"]}, {"$set": {"last_seen_at": datetime.now(timezone.utc).isoformat()}})
    return user


def issue_user_token(user: dict, device_hash: Optional[str] = None) -> str:
    payload = {
        "user_id": user["id"],
        "email": user["email"],
        "exp": datetime.now(timezone.utc) + timedelta(hours=JWT_EXPIRATION_HOURS * 7),
        "iat": datetime.now(timezone.utc),
        "sv": int(user.get("session_version") or 0),
    }
    if device_hash:
        payload["dev"] = device_hash
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def register_login_device(request: Request, user: dict) -> Optional[str]:
    """Limite dispositivi Premium all'accesso (admin/co-admin esenti).

    Solleva 403 con codice device_limit se il piano non ammette altri
    dispositivi: in quel caso nessun token viene emesso.
    """
    try:
        return device_rules.register_device(
            db, user,
            request.headers.get("x-flixit-device-id"),
            user_agent=request.headers.get("user-agent", ""),
            device_name=request.headers.get("x-flixit-device-name", ""),
        )
    except device_rules.DeviceLimitReached as exc:
        raise HTTPException(status_code=403, detail=exc.detail())


def public_user(user: dict) -> dict:
    return _premium.attach_status({
        "id": user["id"], "email": user["email"], **profile_rules.public_profile_fields(user),
        "role": user.get("role", "user"), "must_reset_password": bool(user.get("must_reset_password")), "premium": user.get("premium"), "unlimited_cinema": user.get("unlimited_cinema"),
    })

@app.post("/api/auth/register")
def register_user(data: UserRegister, request: Request):
    """Register new user"""
    import uuid
    
    existing = users.find_one({"email": data.email.lower()})
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    if not re.match(r'^[\w\.-]+@[\w\.-]+\.\w+$', data.email):
        raise HTTPException(status_code=400, detail="Invalid email format")
    
    problem = password_problem(data.password)
    if problem:
        raise HTTPException(status_code=400, detail=problem)
    
    now = datetime.now(timezone.utc).isoformat()
    hashed = bcrypt.hashpw(data.password.encode(), bcrypt.gensalt())
    
    user = {
        "id": str(uuid.uuid4()),
        "email": data.email.lower(),
        "password": hashed.decode(),
        "name": profile_rules.normalize_profile_name(data.name, data.email.split("@")[0]),
        "profileImage": None,
        # Prima registrazione: il frontend mostra «scegli nome e icona».
        # Gli account esistenti non hanno il campo e non vengono bloccati.
        "profile_setup_completed": False,
        "role": "user",
        "banned": False,
        "must_reset_password": False,
        "createdAt": now,
        "updatedAt": now
    }
    users.insert_one(user)
    return {"token": issue_user_token(user, register_login_device(request, user)), "user": public_user(user)}

@app.post("/api/auth/login")
def login_user(data: UserLogin, request: Request):
    """Accesso: limiti ai tentativi, account bloccati e verifica in due passaggi in services/security.
    Poi il limite dispositivi del piano Premium: oltre il limite, niente token."""
    user = account_security.authenticate(data.email, data.password, data.otp)
    return {"token": issue_user_token(user, register_login_device(request, user)), "user": public_user(user)}


@app.post("/api/auth/logout")
def logout_user(request: Request, user = Depends(get_current_user)):
    """Uscita: libera lo slot del dispositivo corrente (limite dispositivi Premium)."""
    released = device_rules.release_device(db, user, request.headers.get("x-flixit-device-id"))
    return {"ok": True, "device_released": released}


@app.get("/api/auth/devices")
def list_my_devices(request: Request, user = Depends(get_current_user)):
    """Dispositivi collegati all'account, con limite del piano (admin esenti)."""
    return device_rules.list_devices(db, user, request.headers.get("x-flixit-device-id"))


@app.delete("/api/auth/devices/{device_id}")
def remove_my_device(device_id: str, user = Depends(get_current_user)):
    """Disconnette un dispositivo: libera lo slot e invalida le sue sessioni."""
    if not device_rules.remove_device(db, user, device_id):
        raise HTTPException(status_code=404, detail="Dispositivo non trovato")
    return {"ok": True}

@app.get("/api/auth/me")
def get_user_profile(user = Depends(get_current_user)):
    """Get current user profile (with role + premium status)"""
    payload = dict(user)
    payload.update(profile_rules.public_profile_fields(user))
    return _premium.attach_status(payload)

@app.put("/api/auth/profile")
def update_user_profile(data: UserUpdate, request: Request, user = Depends(get_current_user)):
    """Update user profile"""
    update_data = {"updatedAt": datetime.now(timezone.utc).isoformat()}
    # Email e password si cambiano solo confermando la password attuale: un token rubato non
    # basta a prendersi l'account. Eccezione: la password provvisoria da cambiare al primo accesso.
    sensitive = data.password is not None or (data.email is not None and data.email.lower() != user.get("email"))
    if sensitive and not user.get("must_reset_password"):
        full = users.find_one({"id": user["id"]}) or {}
        if not data.current_password or not account_security._check_password(full, data.current_password):
            account_security.note_failure(user.get("email"), "password attuale errata (profilo)", user)
            raise HTTPException(status_code=401, detail={"code": "current_password_invalid", "message": "La password attuale non è corretta"})
    
    if data.name is not None:
        name = profile_rules.normalize_profile_name(data.name)
        if not name:
            raise HTTPException(status_code=400, detail="Il nome profilo non può essere vuoto")
        update_data["name"] = name
    
    if data.email is not None:
        existing = users.find_one({"email": data.email.lower(), "id": {"$ne": user["id"]}})
        if existing:
            raise HTTPException(status_code=400, detail="Email already in use")
        if not re.match(r'^[\w\.-]+@[\w\.-]+\.\w+$', data.email):
            raise HTTPException(status_code=400, detail="Invalid email format")
        update_data["email"] = data.email.lower()
    
    if data.password is not None:
        problem = password_problem(data.password)
        if problem:
            raise HTTPException(status_code=400, detail=problem)
        hashed = bcrypt.hashpw(data.password.encode(), bcrypt.gensalt())
        update_data["password"] = hashed.decode()
        update_data["password_changed_at"] = datetime.now(timezone.utc).isoformat()
        update_data["must_reset_password"] = False
    
    if data.profileImage is not None:
        try:
            update_data["profileImage"] = profile_rules.normalize_avatar(data.profileImage)
        except ValueError:
            raise HTTPException(status_code=400, detail="Avatar non valido: scegli un'icona dal catalogo")

    if data.profile_setup_completed is not None:
        update_data["profile_setup_completed"] = bool(data.profile_setup_completed)
        if data.profile_setup_completed:
            update_data["profile_setup_completed_at"] = datetime.now(timezone.utc).isoformat()
    
    users.update_one({"id": user["id"]}, {"$set": update_data})
    if data.password is not None:
        # Nuova password: chiuse tutte le altre sessioni, questa riceve un token nuovo.
        account_security.revoke_sessions(user, "password cambiata")
    elif "email" in update_data:
        account_security.record("email_changed", user, {"new_email": update_data["email"]})
    updated = users.find_one({"id": user["id"]}, {"_id": 0, "password": 0})
    updated.update(profile_rules.public_profile_fields(updated))
    if data.password is not None:
        updated["token"] = issue_user_token(updated, register_login_device(request, updated))
    return updated

@app.get("/api/auth/history")
def get_user_history(user = Depends(get_current_user)):
    """Get user watch history"""
    history = list(user_lists.find({"user_id": user["id"]}, {"_id": 0}).sort("added_at", -1).limit(50))
    return {"items": history}


class AccountDelete(BaseModel):
    password: str = ""


@app.delete("/api/auth/profile")
def delete_user_account(data: Optional[AccountDelete] = None, user = Depends(get_current_user)):
    """Elimina l'account: serve la password (un token rubato non basta). Il superadmin non può
    eliminare se stesso: il sito resterebbe senza chi lo amministra."""
    if user.get("role") == "superadmin":
        raise HTTPException(status_code=400, detail="Il superadmin non può eliminare il proprio account")
    full = users.find_one({"id": user["id"]}) or {}
    if not data or not account_security._check_password(full, data.password):
        account_security.note_failure(user.get("email"), "password errata (eliminazione account)", user)
        raise HTTPException(status_code=401, detail={"code": "current_password_invalid", "message": "La password non è corretta"})
    user_id = user["id"]
    account_security.record("account_deleted", user)
    users.delete_one({"id": user_id})
    from services.account_erasure import erase_user_data
    erase_user_data(db, user_id)
    return {"status": "deleted"}

# =====================
# WATCH PROGRESS ENDPOINTS
# =====================

class WatchProgressUpdate(BaseModel):
    tmdb_id: int
    media_type: str  # "movie" or "tv"
    progress: float  # seconds watched
    duration: float  # total duration in seconds
    title: Optional[str] = None
    backdrop_path: Optional[str] = None
    poster_path: Optional[str] = None
    season: Optional[int] = None
    episode: Optional[int] = None

@app.post("/api/auth/watch-progress")
def save_watch_progress(data: WatchProgressUpdate, user = Depends(get_current_user)):
    """Save or update watch progress for a content item"""
    now = datetime.now(timezone.utc).isoformat()
    user_id = user["id"]

    # If progress >= 95% of duration, mark as completed and remove
    if data.duration > 0 and (data.progress / data.duration) >= 0.95:
        watch_progress.delete_one({"user_id": user_id, "tmdb_id": data.tmdb_id})
        return {"status": "completed", "message": "Content marked as completed and removed from continue watching"}

    # Only save if progress >= 10 seconds (avoid accidental saves)
    if data.progress < 10:
        return {"status": "skipped", "message": "Progress too short to save"}

    doc = {
        "user_id": user_id,
        "tmdb_id": data.tmdb_id,
        "media_type": data.media_type,
        "progress": data.progress,
        "duration": data.duration,
        "title": data.title or "",
        "backdrop_path": data.backdrop_path or "",
        "poster_path": data.poster_path or "",
        "updated_at": now,
    }
    if data.season is not None:
        doc["season"] = data.season
    if data.episode is not None:
        doc["episode"] = data.episode

    watch_progress.update_one(
        {"user_id": user_id, "tmdb_id": data.tmdb_id},
        {"$set": doc, "$setOnInsert": {"created_at": now}},
        upsert=True
    )
    return {"status": "saved", "progress": data.progress, "duration": data.duration}

@app.get("/api/auth/watch-progress")
def get_all_watch_progress(user = Depends(get_current_user)):
    """Get all watch progress items for the current user (continue watching list)"""
    items = list(
        watch_progress.find(
            {"user_id": user["id"]},
            {"_id": 0, "user_id": 0}
        ).sort("updated_at", DESCENDING).limit(20)
    )
    return {"items": items, "username": user.get("name", "Utente")}

@app.get("/api/auth/watch-progress/{tmdb_id}")
def get_watch_progress(tmdb_id: int, user = Depends(get_current_user)):
    """Get watch progress for a specific content"""
    item = watch_progress.find_one(
        {"user_id": user["id"], "tmdb_id": tmdb_id},
        {"_id": 0, "user_id": 0}
    )
    if not item:
        return {"progress": 0, "duration": 0}
    return item

@app.delete("/api/auth/watch-progress/{tmdb_id}")
def delete_watch_progress(tmdb_id: int, user = Depends(get_current_user)):
    """Remove a content from continue watching"""
    watch_progress.delete_one({"user_id": user["id"], "tmdb_id": tmdb_id})
    return {"status": "deleted"}

@app.get("/api/admin/overview")
def admin_overview(admin = Depends(get_current_admin)):
    """Panoramica semplice per la dashboard (anche da telefono)."""
    week_ago = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
    def safe_count(col, query):
        try:
            return col.count_documents(query)
        except Exception:
            return 0
    tickets = db["tickets"]
    hero = hero_settings.find_one({}, {"_id": 0, "contentId": 1, "mediaType": 1, "customTitle": 1, "updatedAt": 1, "detail.title": 1, "detail.name": 1, "detail.backdrop_path": 1}) or {}
    telegram = db["telegram_settings"].find_one({"_id": "telegram"}) or {}
    logs = list(admin_logs.find({}, {"_id": 0}).sort("timestamp", -1).limit(6))
    return {
        "users": safe_count(users, {}),
        "users_week": safe_count(users, {"$or": [{"createdAt": {"$gte": week_ago}}, {"created_at": {"$gte": week_ago}}]}),
        "premium_users": safe_count(users, {"is_premium": True}),
        "tickets_open": safe_count(tickets, {"status": {"$nin": ["closed", "chiuso", "resolved", "risolto"]}}),
        "hero": {
            "contentId": hero.get("contentId"),
            "mediaType": hero.get("mediaType"),
            "title": hero.get("customTitle") or (hero.get("detail") or {}).get("title") or (hero.get("detail") or {}).get("name"),
            "backdrop_path": (hero.get("detail") or {}).get("backdrop_path"),
            "updatedAt": hero.get("updatedAt"),
        },
        "telegram": {
            "enabled": bool(telegram.get("enabled")),
            "channel": telegram.get("channel") or "",
            "token_set": bool((os.environ.get("TELEGRAM_BOT_TOKEN") or "").strip()),
            "posted": safe_count(db["telegram_posts"], {"baseline": {"$ne": True}}),
        },
        "logs": logs,
    }


@app.get("/api/admin/stats")
def get_stats(admin = Depends(get_current_admin)):
    """Get dashboard statistics"""
    total = contents.count_documents({})
    movies = contents.count_documents({"type": "movie"})
    tv = contents.count_documents({"type": "tv"})
    visible = contents.count_documents({"available": True})
    hidden = contents.count_documents({"available": False})
    vixsrc_available = contents.count_documents({"vixsrc_available": True})
    total_seasons = tv_seasons.count_documents({})
    total_episodes = tv_episodes.count_documents({})
    
    last_added = contents.find_one({}, {"_id": 0}, sort=[("createdAt", -1)])
    hero = hero_settings.find_one({}, {"_id": 0})
    
    return {
        "total": total,
        "movies": movies,
        "tvShows": tv,
        "visible": visible,
        "hidden": hidden,
        "vixsrc_available": vixsrc_available,
        "totalSeasons": total_seasons,
        "totalEpisodes": total_episodes,
        "lastAdded": last_added,
        "currentHero": hero
    }

# =====================
# ADMIN LOGS ENDPOINTS
# =====================

@app.get("/api/admin/logs")
def get_admin_logs(
    action: Optional[str] = None,
    page: int = 1,
    limit: int = 50,
    admin = Depends(get_current_admin)
):
    """Get admin activity logs"""
    query = {}
    if action:
        query["action"] = action
    
    total = admin_logs.count_documents(query)
    skip = (page - 1) * limit
    
    items = list(admin_logs.find(query, {"_id": 0}).sort("timestamp", -1).skip(skip).limit(limit))
    
    return {
        "items": items,
        "total": total,
        "page": page,
        "totalPages": (total + limit - 1) // limit
    }

# =====================
# PUBLIC API ENDPOINTS (for frontend)
# =====================

# Drop old index and create compound index for episodes

async def is_title_listed(tmdb_id: int, content_type: str, cache_hours: int = 24) -> bool:
    return True

@app.get("/api/public/tmdb/trending/{media_type}")
@cached_response()
async def get_tmdb_trending(media_type: str = "all", page: int = 1, verify_vixsrc: bool = False):
    """Get trending content directly from TMDB, filtered by vixsrc availability and NO ANIME"""
    endpoint = f"/trending/{media_type}/week"
    data = await fetch_tmdb_pages(endpoint, {"page": page})
    
    if not data or "results" not in data:
        return {"items": [], "total": 0}
    
    items = []
    for item in data["results"]:
        # ❌ SKIP ANIME CONTENT
        if is_anime_content(item):
            continue
            
        tmdb_id = item.get("id")
        item_type = item.get("media_type", media_type if media_type != "all" else "movie")
        
        # Check vixsrc availability
        if verify_vixsrc:
            is_available = await is_title_listed(tmdb_id, item_type)
            if not is_available:
                continue
        
        items.append({
            "tmdbId": tmdb_id,
            "type": item_type,
            "title": item.get("title") or item.get("name"),
            "overview": item.get("overview"),
            "poster_path": item.get("poster_path"),
            "backdrop_path": item.get("backdrop_path"),
            "release_date": item.get("release_date") or item.get("first_air_date"),
            "vote_average": item.get("vote_average", 0),
            "popularity": item.get("popularity", 0),
            "genre_ids": item.get("genre_ids", []),
            "vixsrc_available": True
        })
    
    # ✅ SORT BY TMDB ID for deterministic order
    items.sort(key=lambda x: x["tmdbId"])
    
    items = await filter_available(items)
    return {"items": await enrich_items(items), "total": len(items), "page": page}

@app.get("/api/public/tmdb/popular/{media_type}")
@cached_response()
async def get_tmdb_popular(media_type: str = "movie", page: int = 1, verify_vixsrc: bool = False):
    """Get popular content directly from TMDB, filtered by vixsrc availability and NO ANIME"""
    endpoint = f"/{media_type}/popular"
    data = await fetch_tmdb_pages(endpoint, {"page": page})
    
    if not data or "results" not in data:
        return {"items": [], "total": 0}
    
    items = []
    for item in data["results"]:
        # ❌ SKIP ANIME CONTENT
        if is_anime_content(item):
            continue
            
        tmdb_id = item.get("id")
        
        if verify_vixsrc:
            is_available = await is_title_listed(tmdb_id, media_type)
            if not is_available:
                continue
        
        items.append({
            "tmdbId": tmdb_id,
            "type": media_type,
            "title": item.get("title") or item.get("name"),
            "overview": item.get("overview"),
            "poster_path": item.get("poster_path"),
            "backdrop_path": item.get("backdrop_path"),
            "release_date": item.get("release_date") or item.get("first_air_date"),
            "vote_average": item.get("vote_average", 0),
            "popularity": item.get("popularity", 0),
            "genre_ids": item.get("genre_ids", []),
            "vixsrc_available": True
        })
    
    # ✅ SORT BY TMDB ID for deterministic order
    items.sort(key=lambda x: x["tmdbId"])
    
    items = await filter_available(items)
    return {"items": await enrich_items(items), "total": len(items), "page": page}

@app.get("/api/public/tmdb/top_rated/{media_type}")
@cached_response()
async def get_tmdb_top_rated(media_type: str = "movie", page: int = 1, verify_vixsrc: bool = False):
    """Get top rated content directly from TMDB, filtered by vixsrc availability and NO ANIME"""
    endpoint = f"/{media_type}/top_rated"
    data = await fetch_tmdb_pages(endpoint, {"page": page})
    
    if not data or "results" not in data:
        return {"items": [], "total": 0}
    
    items = []
    for item in data["results"]:
        # ❌ SKIP ANIME CONTENT
        if is_anime_content(item):
            continue
            
        tmdb_id = item.get("id")
        
        if verify_vixsrc:
            is_available = await is_title_listed(tmdb_id, media_type)
            if not is_available:
                continue
        
        items.append({
            "tmdbId": tmdb_id,
            "type": media_type,
            "title": item.get("title") or item.get("name"),
            "overview": item.get("overview"),
            "poster_path": item.get("poster_path"),
            "backdrop_path": item.get("backdrop_path"),
            "release_date": item.get("release_date") or item.get("first_air_date"),
            "vote_average": item.get("vote_average", 0),
            "popularity": item.get("popularity", 0),
            "genre_ids": item.get("genre_ids", []),
            "vixsrc_available": True
        })
    
    # ✅ SORT BY TMDB ID for deterministic order
    items.sort(key=lambda x: x["tmdbId"])
    
    items = await filter_available(items)
    return {"items": await enrich_items(items), "total": len(items), "page": page}

@app.get("/api/public/tmdb/now_playing")
@cached_response()
async def get_tmdb_now_playing(page: int = 1, verify_vixsrc: bool = False):
    """Get now playing movies from TMDB, filtered by vixsrc availability and NO ANIME"""
    data = await fetch_tmdb_pages("/movie/now_playing", {"page": page})
    
    if not data or "results" not in data:
        return {"items": [], "total": 0}
    
    items = []
    for item in data["results"]:
        # ❌ SKIP ANIME CONTENT
        if is_anime_content(item):
            continue
            
        tmdb_id = item.get("id")
        
        if verify_vixsrc:
            is_available = await is_title_listed(tmdb_id, "movie")
            if not is_available:
                continue
        
        items.append({
            "tmdbId": tmdb_id,
            "type": "movie",
            "title": item.get("title"),
            "overview": item.get("overview"),
            "poster_path": item.get("poster_path"),
            "backdrop_path": item.get("backdrop_path"),
            "release_date": item.get("release_date"),
            "vote_average": item.get("vote_average", 0),
            "popularity": item.get("popularity", 0),
            "genre_ids": item.get("genre_ids", []),
            "vixsrc_available": True
        })
    
    # ✅ SORT BY TMDB ID for deterministic order
    items.sort(key=lambda x: x["tmdbId"])
    
    items = await filter_available(items)
    return {"items": await enrich_items(items), "total": len(items), "page": page}


@app.get("/api/public/tmdb/upcoming")
async def get_tmdb_upcoming(page: int = 1):
    """Upcoming: admin-curated "In arrivo" list when configured, otherwise TMDB future releases (IT region)."""
    import coming_soon as _cs
    curated = sorted((_cs.public_item(d) for d in db["coming_soon"].find({"status": "upcoming"})), key=lambda i: (_cs.sort_key(i), i.get("order", 0)))
    if curated:
        curated = await filter_available(curated, limit=max(len(curated), 1))
        return {"items": await enrich_items(curated), "total": len(curated), "page": 1, "curated": True}
    today = datetime.now(timezone.utc).date()
    tomorrow = (today + timedelta(days=1)).isoformat()
    horizon = (today + timedelta(days=180)).isoformat()
    params = {"page": page, "region": "IT", "sort_by": "popularity.desc", "with_release_type": "2|3",
              "primary_release_date.gte": tomorrow, "primary_release_date.lte": horizon, "vote_count.gte": 0}
    data = await fetch_tmdb_pages("/discover/movie", params, pages=2)
    if not data or "results" not in data:
        return {"items": [], "total": 0}
    items = []
    for item in data["results"]:
        if is_anime_content(item) or not (item.get("release_date") or "") > today.isoformat():
            continue
        items.append({
            "tmdbId": item.get("id"),
            "type": "movie",
            "title": item.get("title"),
            "overview": item.get("overview"),
            "poster_path": item.get("poster_path"),
            "backdrop_path": item.get("backdrop_path"),
            "release_date": item.get("release_date"),
            "vote_average": item.get("vote_average", 0),
            "popularity": item.get("popularity", 0),
            "genre_ids": item.get("genre_ids", []),
            "upcoming": True,
        })
    items = sorted((i for i in items if i.get("backdrop_path") or i.get("poster_path")), key=lambda i: i.get("release_date") or "")[:24]
    return {"items": await enrich_items(await filter_available(items, limit=len(items) or 1)), "total": len(items), "page": page}

@app.get("/api/public/tmdb/airing_today")
@cached_response()
async def get_tmdb_airing_today(page: int = 1):
    """Get TV airing today from TMDB"""
    data = await fetch_tmdb_pages("/tv/airing_today", {"page": page})
    if not data or "results" not in data:
        return {"items": [], "total": 0}
    items = []
    for item in data["results"]:
        if is_anime_content(item):
            continue
        items.append({
            "tmdbId": item.get("id"),
            "type": "tv",
            "title": item.get("name"),
            "overview": item.get("overview"),
            "poster_path": item.get("poster_path"),
            "backdrop_path": item.get("backdrop_path"),
            "release_date": item.get("first_air_date"),
            "vote_average": item.get("vote_average", 0),
            "popularity": item.get("popularity", 0),
            "genre_ids": item.get("genre_ids", []),
        })
    items = await filter_available(items)
    return {"items": await enrich_items(items), "total": len(items), "page": page}


@app.get("/api/public/tmdb/on_the_air")
@cached_response()
async def get_tmdb_on_the_air(page: int = 1, verify_vixsrc: bool = False):
    """Get TV shows on the air from TMDB, filtered by vixsrc availability and NO ANIME"""
    data = await fetch_tmdb_pages("/tv/on_the_air", {"page": page})
    
    if not data or "results" not in data:
        return {"items": [], "total": 0}
    
    items = []
    for item in data["results"]:
        # ❌ SKIP ANIME CONTENT
        if is_anime_content(item):
            continue
            
        tmdb_id = item.get("id")
        
        if verify_vixsrc:
            is_available = await is_title_listed(tmdb_id, "tv")
            if not is_available:
                continue
        
        items.append({
            "tmdbId": tmdb_id,
            "type": "tv",
            "title": item.get("name"),
            "overview": item.get("overview"),
            "poster_path": item.get("poster_path"),
            "backdrop_path": item.get("backdrop_path"),
            "release_date": item.get("first_air_date"),
            "vote_average": item.get("vote_average", 0),
            "popularity": item.get("popularity", 0),
            "genre_ids": item.get("genre_ids", []),
            "vixsrc_available": True
        })
    
    # ✅ SORT BY TMDB ID for deterministic order
    items.sort(key=lambda x: x["tmdbId"])
    
    items = await filter_available(items)
    return {"items": await enrich_items(items), "total": len(items), "page": page}

@app.get("/api/public/contents/home")
async def get_home_contents(limit: int = 50, verify_vixsrc: bool = False):
    """Get contents for home page directly from TMDB, filtered by vixsrc availability and NO ANIME"""
    all_items = []
    
    # Fetch trending
    trending_data = await fetch_tmdb_data("/trending/all/week", {"page": 1})
    if trending_data and "results" in trending_data:
        for item in trending_data["results"][:20]:
            # ❌ SKIP ANIME CONTENT
            if is_anime_content(item):
                continue
                
            tmdb_id = item.get("id")
            item_type = item.get("media_type", "movie")
            
            if verify_vixsrc:
                is_available = await is_title_listed(tmdb_id, item_type)
                if not is_available:
                    continue
            
            all_items.append({
                "tmdbId": tmdb_id,
                "type": item_type,
                "title": item.get("title") or item.get("name"),
                "overview": item.get("overview"),
                "poster_path": item.get("poster_path"),
                "backdrop_path": item.get("backdrop_path"),
                "release_date": item.get("release_date") or item.get("first_air_date"),
                "vote_average": item.get("vote_average", 0),
                "popularity": item.get("popularity", 0),
                "genre_ids": item.get("genre_ids", []),
                "_section": "trending",
                "vixsrc_available": True
            })
    
    # Fetch popular movies
    popular_movies = await fetch_tmdb_data("/movie/popular", {"page": 1})
    if popular_movies and "results" in popular_movies:
        for item in popular_movies["results"][:15]:
            # ❌ SKIP ANIME CONTENT
            if is_anime_content(item):
                continue
                
            tmdb_id = item.get("id")
            
            if verify_vixsrc:
                is_available = await is_title_listed(tmdb_id, "movie")
                if not is_available:
                    continue
            
            all_items.append({
                "tmdbId": tmdb_id,
                "type": "movie",
                "title": item.get("title"),
                "overview": item.get("overview"),
                "poster_path": item.get("poster_path"),
                "backdrop_path": item.get("backdrop_path"),
                "release_date": item.get("release_date"),
                "vote_average": item.get("vote_average", 0),
                "popularity": item.get("popularity", 0),
                "genre_ids": item.get("genre_ids", []),
                "_section": "popular_movies",
                "vixsrc_available": True
            })
    
    # Fetch popular TV
    popular_tv = await fetch_tmdb_data("/tv/popular", {"page": 1})
    if popular_tv and "results" in popular_tv:
        for item in popular_tv["results"][:15]:
            # ❌ SKIP ANIME CONTENT
            if is_anime_content(item):
                continue
                
            tmdb_id = item.get("id")
            
            if verify_vixsrc:
                is_available = await is_title_listed(tmdb_id, "tv")
                if not is_available:
                    continue
            
            all_items.append({
                "tmdbId": tmdb_id,
                "type": "tv",
                "title": item.get("name"),
                "overview": item.get("overview"),
                "poster_path": item.get("poster_path"),
                "backdrop_path": item.get("backdrop_path"),
                "release_date": item.get("first_air_date"),
                "vote_average": item.get("vote_average", 0),
                "popularity": item.get("popularity", 0),
                "genre_ids": item.get("genre_ids", []),
                "_section": "popular_tv",
                "vixsrc_available": True
            })
    
    # Fetch top rated
    top_rated = await fetch_tmdb_data("/movie/top_rated", {"page": 1})
    if top_rated and "results" in top_rated:
        for item in top_rated["results"][:10]:
            # ❌ SKIP ANIME CONTENT
            if is_anime_content(item):
                continue
                
            tmdb_id = item.get("id")
            
            if verify_vixsrc:
                is_available = await is_title_listed(tmdb_id, "movie")
                if not is_available:
                    continue
            
            all_items.append({
                "tmdbId": tmdb_id,
                "type": "movie",
                "title": item.get("title"),
                "overview": item.get("overview"),
                "poster_path": item.get("poster_path"),
                "backdrop_path": item.get("backdrop_path"),
                "release_date": item.get("release_date"),
                "vote_average": item.get("vote_average", 0),
                "popularity": item.get("popularity", 0),
                "genre_ids": item.get("genre_ids", []),
                "_section": "top_rated",
                "vixsrc_available": True
            })
    
    # Remove duplicates and sort deterministically
    seen = set()
    unique_items = []
    for item in all_items:
        if item["tmdbId"] not in seen:
            seen.add(item["tmdbId"])
            item["release_date_it"] = format_italian_date(item.get("release_date"))
            unique_items.append(item)
    
    # ✅ SORT EACH SECTION BY TMDB ID for deterministic order
    # Group by section first
    sections = {
        "trending": sorted([c for c in unique_items if c.get("_section") == "trending"], key=lambda x: x["tmdbId"])[:12],
        "popular_movies": sorted([c for c in unique_items if c.get("_section") == "popular_movies"], key=lambda x: x["tmdbId"])[:12],
        "popular_tv": sorted([c for c in unique_items if c.get("_section") == "popular_tv"], key=lambda x: x["tmdbId"])[:12],
        "top_rated": sorted([c for c in unique_items if c.get("_section") == "top_rated"], key=lambda x: x["tmdbId"])[:12],
    }
    
    return {
        "items": unique_items[:limit],
        "total": len(unique_items),
        "sections": sections
    }

@app.get("/api/public/contents/all")
async def get_all_contents(
    media_type: str = None,
    limit: int = 100,
    sort_by: str = "popularity",
    verify_vixsrc: bool = False
):
    """Get all contents from TMDB, filtered by vixsrc availability"""
    items = []
    
    # Determine which endpoint to use
    if media_type == "tv":
        endpoints = ["/tv/popular", "/tv/top_rated", "/tv/on_the_air"]
    elif media_type == "movie":
        endpoints = ["/movie/popular", "/movie/top_rated", "/movie/now_playing"]
    else:
        endpoints = ["/trending/all/week", "/movie/popular", "/tv/popular"]
    
    for endpoint in endpoints:
        data = await fetch_tmdb_data(endpoint, {"page": 1})
        if not data or "results" not in data:
            continue
        
        for item in data["results"]:
            tmdb_id = item.get("id")
            item_type = item.get("media_type") or ("tv" if "/tv/" in endpoint else "movie")
            
            if media_type and media_type != "mixed" and item_type != media_type:
                continue
            
            if verify_vixsrc:
                is_available = await is_title_listed(tmdb_id, item_type)
                if not is_available:
                    continue
            
            items.append({
                "tmdbId": tmdb_id,
                "type": item_type,
                "title": item.get("title") or item.get("name"),
                "overview": item.get("overview"),
                "poster_path": item.get("poster_path"),
                "backdrop_path": item.get("backdrop_path"),
                "release_date": item.get("release_date") or item.get("first_air_date"),
                "vote_average": item.get("vote_average", 0),
                "popularity": item.get("popularity", 0),
                "genre_ids": item.get("genre_ids", []),
                "vixsrc_available": True
            })
    
    # Remove duplicates
    seen = set()
    unique_items = []
    for item in items:
        if item["tmdbId"] not in seen:
            seen.add(item["tmdbId"])
            item["release_date_it"] = format_italian_date(item.get("release_date"))
            unique_items.append(item)
    
    # Sort
    if sort_by == "vote_average":
        unique_items.sort(key=lambda x: x.get("vote_average", 0), reverse=True)
    elif sort_by == "release_date":
        unique_items.sort(key=lambda x: x.get("release_date", ""), reverse=True)
    else:
        unique_items.sort(key=lambda x: x.get("popularity", 0), reverse=True)
    
    return {"items": unique_items[:limit], "total": len(unique_items)}

@app.get("/api/public/contents/available")
async def get_available_contents():
    """Get available content IDs from TMDB trending, verified on vixsrc"""
    data = await fetch_tmdb_data("/trending/all/week", {"page": 1})
    
    if not data or "results" not in data:
        return {"items": []}
    
    items = []
    for item in data["results"]:
        tmdb_id = item.get("id")
        item_type = item.get("media_type", "movie")
        
        is_available = await is_title_listed(tmdb_id, item_type)
        if is_available:
            items.append({
                "tmdbId": tmdb_id,
                "type": item_type,
                "vixsrc_available": True
            })
    
    return {"items": items}

async def _pick_titled_poster(media_type: str, tmdb_id: int) -> Optional[str]:
    """Poster TMDB con il titolo stampato: prima italiano, poi inglese."""
    try:
        data = await fetch_tmdb_data(f"/{media_type}/{tmdb_id}/images", {"include_image_language": "it,en"})
    except Exception:
        return None
    posters = (data or {}).get("posters") or []
    for lang in ("it", "en"):
        cands = [p for p in posters if p.get("iso_639_1") == lang and p.get("file_path")]
        if cands:
            cands.sort(key=lambda p: (p.get("vote_average") or 0, p.get("width") or 0), reverse=True)
            return cands[0]["file_path"]
    return None


@app.get("/api/public/hero")
async def get_public_hero():
    """Get hero settings - fetch content details from TMDB"""
    from fastapi.responses import JSONResponse
    
    hero = hero_settings.find_one({}, {"_id": 0})
    await refresh_catalog()

    async def trending_fallback():
        trending = await fetch_tmdb_data("/trending/all/day")
        for it in (trending or {}).get("results") or []:
            mt = it.get("media_type")
            if mt in ("movie", "tv") and is_listed(mt, it.get("id")) and not is_anime_content(it):
                return it["id"], mt
        return None

    if not hero or not hero.get("contentId"):
        fb = await trending_fallback()
        hero = {"contentId": str(fb[0]), "mediaType": fb[1], "fallback": True} if fb else None

    if hero and hero.get("contentId"):
        # Fetch content details from TMDB
        tmdb_id = int(hero["contentId"])
        media_type = hero.get("mediaType", "tv")

        # Strict Italian-audio filter also applies to the hero: fall back to the first trending title available
        if not is_listed(media_type, tmdb_id):
            fb = await trending_fallback()
            if fb:
                tmdb_id, media_type = fb
                hero = {k: v for k, v in hero.items() if k not in ("customTitle", "customDescription", "customBackdrop", "seasonLabel")}
                hero["contentId"] = str(tmdb_id)
                hero["fallback"] = True
        
        tmdb_data, assets, titled_poster = await asyncio.gather(
            fetch_tmdb_data(f"/{media_type}/{tmdb_id}"),
            get_media_assets(media_type, tmdb_id),
            _pick_titled_poster(media_type, tmdb_id),
        )
        
        hero_response = dict(hero)
        hero_response["mediaType"] = media_type
        hero_response["hero_poster_path"] = titled_poster or (tmdb_data or {}).get("poster_path")
        if tmdb_data:
            hero_response["release_date_it"] = format_italian_date(
                tmdb_data.get("release_date") or tmdb_data.get("first_air_date")
            )
            # Everything the hero needs to paint in ONE request (no client-side TMDB waterfall)
            hero_response["detail"] = {
                "id": tmdb_data.get("id"),
                "title": tmdb_data.get("title"), "name": tmdb_data.get("name"),
                "overview": tmdb_data.get("overview"),
                "backdrop_path": tmdb_data.get("backdrop_path"), "poster_path": tmdb_data.get("poster_path"),
                "release_date": tmdb_data.get("release_date"), "first_air_date": tmdb_data.get("first_air_date"),
                "vote_average": tmdb_data.get("vote_average"),
                "genres": tmdb_data.get("genres") or [],
                "number_of_seasons": tmdb_data.get("number_of_seasons"),
                "runtime": tmdb_data.get("runtime"),
            }
        if assets:
            hero_response["assets"] = {k: assets.get(k) for k in ("titled_backdrop_path", "logo_path", "trailer_key", "runtime", "number_of_seasons", "certification", "backdrop_path", "poster_path")}
        
        return JSONResponse(
            content=hero_response,
            headers={"Cache-Control": "public, max-age=60, stale-while-revalidate=300"},
        )
    return JSONResponse(content={}, headers={"Cache-Control": "no-cache"})

@app.get("/api/public/check-availability/{media_type}/{tmdb_id}")
async def check_content_availability(media_type: str, tmdb_id: int):
    """
    Check if a specific content is available on vixsrc.to
    Now returns availability status but doesn't block content display
    """
    # First verify it exists on TMDB
    tmdb_data = await fetch_tmdb_data(f"/{media_type}/{tmdb_id}")
    if not tmdb_data:
        return {
            "tmdb_exists": False,
            "vixsrc_available": False,
            "available": True,  # Still allow to show details
            "show_warning": True,
            "reason": "Content not found on TMDB"
        }
    
    # Check vixsrc availability
    vixsrc_result = await is_title_listed(tmdb_id, media_type)
    
    return {
        "tmdb_exists": True,
        "vixsrc_available": vixsrc_result,
        "available": True,  # Always allow content to be shown
        "show_warning": not vixsrc_result,  # Show warning if not on vixsrc
        "tmdb_id": tmdb_id,
        "media_type": media_type,
        "title": tmdb_data.get("title") or tmdb_data.get("name"),
        "warning_message": "Questo contenuto potrebbe non essere disponibile per la visione" if not vixsrc_result else None
    }

async def _listed_within(item_id, item_type, seconds: float = 2.0) -> bool:
    """Verifica della disponibilità con attesa limitata: se non arriva in tempo vale la regola di
    is_title_listed per i titoli non ancora verificati (mostrati), e la verifica continua in background."""
    job = asyncio.ensure_future(is_title_listed(item_id, item_type))
    done, _ = await asyncio.wait({job}, timeout=seconds)
    if job in done and not job.cancelled() and job.exception() is None:
        return bool(job.result())
    return True


@app.get("/api/public/sections/data")
@cached_response()
async def get_sections_with_content():
    """
    Get all active sections with their content filtered by vixsrc availability.
    Non più usato dal frontend (la home usa home-bootstrap-fast), ma pubblico: memorizzato e con verifiche
    in parallelo e attesa limitata (prima: verifiche in serie, fino a 30 s dopo un avvio).
    """
    # Get active sections from database ordered by order field
    active_sections = await asyncio.to_thread(lambda: list(sections.find({"active": True}, {"_id": 0}).sort("order", 1)))
    
    if not active_sections:
        return {"sections": [], "message": "No sections configured. Admin must create sections."}
    
    result_sections = []
    
    for section in active_sections:
        section_type = section.get("apiString") or section.get("section_type", "popular")
        media_type = section.get("mediaType") or section.get("media_type", "movie")
        section_name = section.get("name", "Contenuti")
        
        # Determine the TMDB endpoint based on section type
        if section_type == "trending":
            if media_type == "mixed" or media_type == "all":
                endpoint = "/trending/all/week"
            else:
                endpoint = f"/trending/{media_type}/week"
        elif section_type == "popular":
            endpoint = f"/{media_type}/popular"
        elif section_type == "top_rated":
            endpoint = f"/{media_type}/top_rated"
        elif section_type in ("now_playing", "upcoming"):
            continue  # al cinema o non ancora usciti: niente piattaforme
        elif section_type == "airing_today":
            endpoint = "/tv/airing_today"
        elif section_type == "on_the_air":
            endpoint = "/tv/on_the_air"
        else:
            endpoint = f"/{media_type}/popular"
        
        # Fetch from TMDB
        tmdb_data = await fetch_tmdb_data(endpoint, {"page": 1})
        
        if not tmdb_data or "results" not in tmdb_data:
            continue
        
        # Filter by vixsrc availability
        items = []
        candidates = tmdb_data["results"][:20]
        kinds = [c.get("media_type", media_type if media_type not in ["mixed", "all"] else "movie") for c in candidates]
        listed = await asyncio.gather(*(_listed_within(c.get("id"), k) for c, k in zip(candidates, kinds)))
        for item, item_type, is_available in zip(candidates, kinds, listed):
            item_id = item.get("id")
            if not is_available:
                continue
            
            items.append({
                "tmdbId": item_id,
                "id": item_id,
                "type": item_type,
                "media_type": item_type,
                "title": item.get("title") or item.get("name"),
                "name": item.get("name") or item.get("title"),
                "overview": item.get("overview"),
                "poster_path": item.get("poster_path"),
                "backdrop_path": item.get("backdrop_path"),
                "release_date": item.get("release_date") or item.get("first_air_date"),
                "vote_average": item.get("vote_average", 0),
                "popularity": item.get("popularity", 0),
                "genre_ids": item.get("genre_ids", []),
                "vixsrc_available": True
            })
            
            # Limit to 12 items per section
            if len(items) >= 12:
                break
        
        if items:
            result_sections.append({
                "name": section_name,
                "section_type": section_type,
                "media_type": media_type,
                "order": section.get("order", 0),
                "items": items
            })
    
    return {"sections": result_sections}

# =====================
# VIEW TRACKING & TOP 10 ENDPOINTS
# =====================

class ViewRecord(BaseModel):
    tmdb_id: int
    media_type: str  # "movie" or "tv"

# Le visualizzazioni alimentano classifiche e archivio: un limite per IP (tenuto solo in memoria)
# impedisce di gonfiarle con richieste a raffica.
from services.site_stats import RateLimit as _RateLimit  # noqa: E402
from services.security import client_ip as _client_ip  # noqa: E402
_view_limit = _RateLimit(limit=30, window=600.0)


@app.post("/api/public/record-view")
async def record_view(data: ViewRecord, request: Request):
    """
    Record a view for a piece of content.
    Upserts the view count in the content_views collection.
    """
    if data.media_type not in ("movie", "tv"):
        raise HTTPException(status_code=400, detail="media_type must be 'movie' or 'tv'")
    if not _view_limit.allow(_client_ip(request)):
        return {"success": False, "limited": True}

    now = datetime.now(timezone.utc).isoformat()
    content_views.update_one(
        {"tmdbId": data.tmdb_id, "type": data.media_type},
        {
            "$inc": {"views": 1},
            "$setOnInsert": {"tmdbId": data.tmdb_id, "type": data.media_type, "createdAt": now},
            "$set": {"updatedAt": now}
        },
        upsert=True
    )
    return {"success": True}


@app.get("/api/public/top10")
@cached_response()
async def get_top10():
    """
    Return the top 10 most-viewed contents from the content_views collection.
    Each item is enriched with TMDB metadata.
    Falls back to TMDB popularity when no views are recorded yet.
    """
    # Fetch top 10 by views from DB
    top_views = list(
        content_views.find({}, {"_id": 0})
        .sort("views", DESCENDING)
        .limit(20)  # fetch extra to account for TMDB fetch failures
    )

    await refresh_catalog()
    items = []
    if top_views:
        top_views = [r for r in top_views if is_listed(r["type"], r["tmdbId"])][:12]
        details = await asyncio.gather(*(fetch_tmdb_data(f"/{r['type']}/{r['tmdbId']}") for r in top_views))
        for record, tmdb_data in zip(top_views, details):
            tmdb_id = record["tmdbId"]
            media_type = record["type"]
            if not tmdb_data:
                continue
            items.append({
                "tmdbId": tmdb_id,
                "type": media_type,
                "title": tmdb_data.get("title") or tmdb_data.get("name"),
                "overview": tmdb_data.get("overview", ""),
                "poster_path": tmdb_data.get("poster_path"),
                "backdrop_path": tmdb_data.get("backdrop_path"),
                "release_date": tmdb_data.get("release_date") or tmdb_data.get("first_air_date"),
                "vote_average": tmdb_data.get("vote_average", 0),
                "genre_ids": [g["id"] for g in tmdb_data.get("genres", [])],
                "views": record.get("views", 0),
                "position": len(items) + 1,
            })
            if len(items) >= 10:
                break

    # Fallback: use TMDB trending when no views recorded yet
    if len(items) < 10:
        trending_data = await fetch_tmdb_pages("/trending/all/week", {"page": 1}, pages=2)
        existing_ids = {it["tmdbId"] for it in items}
        if trending_data and "results" in trending_data:
            for item in trending_data["results"]:
                tmdb_id = item.get("id")
                if tmdb_id in existing_ids:
                    continue
                if is_anime_content(item):
                    continue
                media_type = item.get("media_type", "movie")
                if not is_listed(media_type, tmdb_id):
                    continue
                items.append({
                    "tmdbId": tmdb_id,
                    "type": media_type,
                    "title": item.get("title") or item.get("name"),
                    "overview": item.get("overview", ""),
                    "poster_path": item.get("poster_path"),
                    "backdrop_path": item.get("backdrop_path"),
                    "release_date": item.get("release_date") or item.get("first_air_date"),
                    "vote_average": item.get("vote_average", 0),
                    "genre_ids": item.get("genre_ids", []),
                    "views": 0,
                    "position": len(items) + 1,
                })
                existing_ids.add(tmdb_id)
                if len(items) >= 10:
                    break

    # Re-assign positions
    for i, item in enumerate(items):
        item["position"] = i + 1

    return {"enabled": True, "items": await enrich_items(items[:10])}


@app.get("/api/public/homepage/trending")
@cached_response()
async def get_homepage_trending():
    """Get trending content for the homepage 'I titoli del momento' row."""
    data = await fetch_tmdb_pages("/trending/all/week", {"page": 1}, pages=3)
    if not data or "results" not in data:
        return {"items": []}

    items = []
    for item in data["results"]:
        if is_anime_content(item):
            continue
        tmdb_id = item.get("id")
        media_type = item.get("media_type", "movie")
        items.append({
            "tmdbId": tmdb_id,
            "type": media_type,
            "title": item.get("title") or item.get("name"),
            "overview": item.get("overview", ""),
            "poster_path": item.get("poster_path"),
            "backdrop_path": item.get("backdrop_path"),
            "release_date": item.get("release_date") or item.get("first_air_date"),
            "vote_average": item.get("vote_average", 0),
            "genre_ids": item.get("genre_ids", []),
            "popularity": item.get("popularity", 0),
        })

    items = await filter_available(items)
    return {"items": await enrich_items(items)}


@app.get("/api/public/homepage/latest")
@cached_response()
async def get_homepage_latest():
    """Get recently added / now playing content for the homepage 'Aggiunti di recente' row."""
    movies_data, tv_data = await asyncio.gather(fetch_tmdb_pages("/movie/now_playing", {"page": 1}), fetch_tmdb_pages("/tv/on_the_air", {"page": 1}))

    items = []
    seen = set()

    for data, media_type in [(movies_data, "movie"), (tv_data, "tv")]:
        if not data or "results" not in data:
            continue
        for item in data["results"]:
            if is_anime_content(item):
                continue
            tmdb_id = item.get("id")
            if tmdb_id in seen:
                continue
            seen.add(tmdb_id)
            items.append({
                "tmdbId": tmdb_id,
                "type": media_type,
                "title": item.get("title") or item.get("name"),
                "overview": item.get("overview", ""),
                "poster_path": item.get("poster_path"),
                "backdrop_path": item.get("backdrop_path"),
                "release_date": item.get("release_date") or item.get("first_air_date"),
                "vote_average": item.get("vote_average", 0),
                "genre_ids": item.get("genre_ids", []),
                "popularity": item.get("popularity", 0),
            })

    # Sort by release date descending
    items.sort(key=lambda x: x.get("release_date") or "", reverse=True)
    items = await filter_available(items)
    return {"items": await enrich_items(items[:20])}


# =====================
# TV SERIES ENDPOINTS - FROM TMDB
# =====================

@app.get("/api/public/tv/{tmdb_id}/seasons")
async def get_tv_seasons(tmdb_id: int):
    """Get all seasons for a TV show - OTTIMIZZATO per velocità"""
    # Fetch TV show details from TMDB
    tv_data = await fetch_tmdb_data(f"/tv/{tmdb_id}")
    if not tv_data:
        raise HTTPException(status_code=404, detail="TV show not found on TMDB")
    
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    
    # Get seasons from TMDB data
    seasons_list = tv_data.get("seasons", [])
    
    # Return ALL seasons (except specials), SENZA check vixsrc per velocità
    all_seasons = []
    for season in seasons_list:
        season_number = season.get("season_number", 0)
        if season_number == 0:  # Skip specials
            continue
        
        season_air_date = season.get("air_date")
        
        # Check if season has aired
        is_aired = season_air_date and season_air_date <= today
        
        all_seasons.append({
            "season_number": season_number,
            "name": season.get("name"),
            "overview": season.get("overview"),
            "poster_path": season.get("poster_path"),
            "air_date": season_air_date,
            "air_date_it": format_italian_date(season_air_date),
            "episode_count": season.get("episode_count", 0),
            "vote_average": season.get("vote_average", 0),
            "is_aired": is_aired,
            "vixsrc_available": is_aired  # Se aired, consideriamo disponibile
        })
    
    return {
        "tmdbId": tmdb_id,
        "title": tv_data.get("name"),
        "status": tv_data.get("status"),
        "in_production": tv_data.get("in_production", False),
        "total_seasons": len(all_seasons),
        "seasons": all_seasons
    }

@app.get("/api/public/tv/{tmdb_id}/season/{season_number}")
async def get_tv_season_episodes(tmdb_id: int, season_number: int):
    """Get episodes for a specific season - OTTIMIZZATO per velocità"""
    # Fetch season details from TMDB
    season_data = await fetch_tmdb_data(f"/tv/{tmdb_id}/season/{season_number}")
    if not season_data:
        raise HTTPException(status_code=404, detail="Season not found on TMDB")
    
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    season_air_date = season_data.get("air_date")
    
    # Check if season has aired at all
    season_is_aired = season_air_date and season_air_date <= today
    
    if not season_is_aired:
        # Season not yet aired - return info with release date
        return {
            "tmdbId": tmdb_id,
            "season": {
                "season_number": season_number,
                "name": season_data.get("name"),
                "overview": season_data.get("overview"),
                "poster_path": season_data.get("poster_path"),
                "air_date": season_air_date,
                "air_date_it": format_italian_date(season_air_date),
            },
            "total_episodes": 0,
            "episodes": [],
            "is_aired": False,
            "release_date": season_air_date,
            "release_date_it": format_italian_date(season_air_date),
            "message": f"Questa stagione sarà disponibile dal {format_italian_date(season_air_date)}" if season_air_date else "Data di uscita non ancora annunciata"
        }
    
    # OTTIMIZZAZIONE: Mostra tutti gli episodi aired senza controllare vixsrc singolarmente
    # Questo rende il cambio stagione IMMEDIATO
    episodes_list = []
    for ep in season_data.get("episodes", []):
        air_date = ep.get("air_date")
        ep_number = ep.get("episode_number")
        
        # Skip episodes not yet aired
        if not air_date or air_date > today:
            continue
        
        # Include episode (vixsrc check rimosso per velocità)
        episodes_list.append({
            "episode_number": ep_number,
            "name": ep.get("name"),
            "overview": ep.get("overview"),
            "still_path": ep.get("still_path"),
            "air_date": air_date,
            "air_date_it": format_italian_date(air_date),
            "runtime": ep.get("runtime"),
            "vote_average": ep.get("vote_average", 0),
            "vote_count": ep.get("vote_count", 0),
            "vixsrc_available": True  # Assunto disponibile
        })
    
    season_info = {
        "season_number": season_number,
        "name": season_data.get("name"),
        "overview": season_data.get("overview"),
        "poster_path": season_data.get("poster_path"),
        "air_date": season_data.get("air_date"),
        "air_date_it": format_italian_date(season_data.get("air_date"))
    }
    
    return {
        "tmdbId": tmdb_id,
        "season": season_info,
        "total_episodes": len(episodes_list),
        "episodes": episodes_list
    }

@app.get("/api/public/content/{tmdb_id}")
async def get_content_by_tmdb_id(tmdb_id: int, media_type: str = "movie"):
    """Get single content by TMDB ID directly from TMDB, verify vixsrc availability"""
    # Try movie first, then TV
    content = await fetch_tmdb_data(f"/{media_type}/{tmdb_id}")
    if not content:
        # Try the other type
        other_type = "tv" if media_type == "movie" else "movie"
        content = await fetch_tmdb_data(f"/{other_type}/{tmdb_id}")
        if content:
            media_type = other_type
    
    if not content:
        raise HTTPException(status_code=404, detail="Content not found on TMDB")
    
    # Check vixsrc availability
    is_available = await is_title_listed(tmdb_id, media_type)
    
    result = {
        "tmdbId": tmdb_id,
        "type": media_type,
        "title": content.get("title") or content.get("name"),
        "original_title": content.get("original_title") or content.get("original_name"),
        "overview": content.get("overview"),
        "poster_path": content.get("poster_path"),
        "backdrop_path": content.get("backdrop_path"),
        "release_date": content.get("release_date") or content.get("first_air_date"),
        "release_date_it": format_italian_date(content.get("release_date") or content.get("first_air_date")),
        "vote_average": content.get("vote_average", 0),
        "vote_count": content.get("vote_count", 0),
        "popularity": content.get("popularity", 0),
        "genres": content.get("genres", []),
        "runtime": content.get("runtime"),
        "status": content.get("status"),
        "tagline": content.get("tagline"),
        "vixsrc_available": is_available
    }
    
    # Add TV-specific fields
    if media_type == "tv":
        result["number_of_seasons"] = content.get("number_of_seasons", 0)
        result["number_of_episodes"] = content.get("number_of_episodes", 0)
        result["networks"] = content.get("networks", [])
        result["created_by"] = content.get("created_by", [])
    
    return result

@app.get("/api/public/contents/by-section/{section_type}/{media_type}")
async def get_contents_by_section(
    section_type: str,
    media_type: str,
    page: int = 1,
    limit: int = 20,
    verify_vixsrc: bool = False
):
    """Get contents by section directly from TMDB, filtered by vixsrc availability"""
    # Map section type to TMDB endpoint
    endpoint_map = {
        "popular": f"/{media_type}/popular",
        "trending": f"/trending/{media_type}/week",
        "top_rated": f"/{media_type}/top_rated",
        "now_playing": "/movie/now_playing",
        "upcoming": "/movie/upcoming",
        "airing_today": "/tv/airing_today",
        "on_the_air": "/tv/on_the_air",
    }
    
    if section_type in ("now_playing", "upcoming"):
        # Al cinema o non ancora usciti: non sono su nessuna piattaforma.
        return {"items": [], "total": 0, "page": page, "totalPages": 0}
    endpoint = endpoint_map.get(section_type, f"/{media_type}/popular")
    data = await fetch_tmdb_pages(endpoint, {"page": page})
    
    if not data or "results" not in data:
        return {"items": [], "total": 0, "page": page, "totalPages": 0}
    
    items = []
    for item in data["results"][:limit]:
        tmdb_id = item.get("id")
        item_type = item.get("media_type", media_type)
        
        if verify_vixsrc:
            is_available = await is_title_listed(tmdb_id, item_type)
            if not is_available:
                continue
        
        items.append({
            "tmdbId": tmdb_id,
            "type": item_type,
            "title": item.get("title") or item.get("name"),
            "overview": item.get("overview"),
            "poster_path": item.get("poster_path"),
            "backdrop_path": item.get("backdrop_path"),
            "release_date": item.get("release_date") or item.get("first_air_date"),
            "release_date_it": format_italian_date(item.get("release_date") or item.get("first_air_date")),
            "vote_average": item.get("vote_average", 0),
            "popularity": item.get("popularity", 0),
            "vixsrc_available": True
        })
    
    items = await filter_available(items, limit=len(items) or 1)
    return {
        "items": items,
        "total": len(items),
        "page": page,
        "totalPages": 1
    }

@app.get("/api/public/search")
async def search_contents(q: str, page: int = 1, limit: int = 20, verify_vixsrc: bool = False):
    """Search contents on TMDB, filtered by vixsrc availability"""
    if not q or len(q) < 2:
        return {"items": [], "total": 0}
    
    # Search on TMDB
    data = await fetch_tmdb_data("/search/multi", {"query": q, "page": page})
    
    if not data or "results" not in data:
        return {"items": [], "total": 0}
    
    items = []
    for item in data["results"]:
        media_type = item.get("media_type")
        if media_type not in ["movie", "tv"]:
            continue
        
        tmdb_id = item.get("id")
        
        if verify_vixsrc:
            is_available = await is_title_listed(tmdb_id, media_type)
            if not is_available:
                continue
        
        items.append({
            "tmdbId": tmdb_id,
            "type": media_type,
            "title": item.get("title") or item.get("name"),
            "overview": item.get("overview"),
            "poster_path": item.get("poster_path"),
            "backdrop_path": item.get("backdrop_path"),
            "release_date": item.get("release_date") or item.get("first_air_date"),
            "release_date_it": format_italian_date(item.get("release_date") or item.get("first_air_date")),
            "vote_average": item.get("vote_average", 0),
            "popularity": item.get("popularity", 0),
            "vixsrc_available": True
        })
    
    items = await filter_available(items, limit=limit)
    return {
        "items": items,
        "total": len(items),
        "page": page,
        "totalPages": data.get("total_pages", 1)
    }

# =====================
# USER LIST ENDPOINTS
# =====================


# =====================
# PROPRIETARIO DI LISTA, VOTI E "MI PIACE"
# =====================
# Chi non ha un account usa un identificativo casuale del browser ("user_xxxxxxxxx"); chi ha
# fatto l'accesso usa sempre il proprio account, qualunque id arrivi nella richiesta. Così nessuno
# può leggere o modificare la lista di un altro account conoscendone l'id. Al primo uso con
# l'account, i titoli salvati dal browser prima dell'accesso passano all'account.
GUEST_ID_RE = re.compile(r"^(user_[a-z0-9]{4,24}|guest)$")
_GUEST_COLLECTIONS = ("user_lists", "user_ratings", "user_likes")


def _adopt_guest_data(guest_id: str, account_id: str) -> None:
    if not GUEST_ID_RE.match(guest_id or "") or guest_id == "guest":
        return
    for name in _GUEST_COLLECTIONS:
        col = db[name]
        for doc in col.find({"user_id": guest_id}):
            key = {"user_id": account_id, "media_id": doc.get("media_id"), "media_type": doc.get("media_type")}
            if not col.find_one(key, {"_id": 1}):
                col.insert_one({**{k: v for k, v in doc.items() if k != "_id"}, **key})
        col.delete_many({"user_id": guest_id})


def owner_id(request: Request, claimed: str) -> str:
    auth = request.headers.get("authorization", "")
    if auth.startswith("Bearer ") and len(auth) > 7:
        user = _decode_token_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=auth[7:]))
        if claimed and claimed != user["id"]:
            _adopt_guest_data(claimed, user["id"])
        return user["id"]
    if GUEST_ID_RE.match(claimed or ""):
        return claimed
    raise HTTPException(status_code=401, detail="Accedi per vedere questa lista")

@app.post("/api/user/list/add")
def add_to_list(item: ListItem, request: Request):
    """Add item to user's list"""
    item.user_id = owner_id(request, item.user_id)
    existing = user_lists.find_one({
        "user_id": item.user_id,
        "media_id": item.media_id,
        "media_type": item.media_type
    }, {"_id": 0})
    
    if existing:
        return {"success": True, "in_list": True, "message": "Already in list"}
    
    user_lists.insert_one({
        "user_id": item.user_id,
        "media_id": item.media_id,
        "media_type": item.media_type,
        "title": item.title,
        "poster_path": item.poster_path,
        "backdrop_path": item.backdrop_path,
        "added_at": datetime.now(timezone.utc).isoformat()
    })
    
    return {"success": True, "in_list": True, "message": "Added to list"}

@app.post("/api/user/list/remove")
def remove_from_list(item: ListItem, request: Request):
    """Remove item from user's list"""
    item.user_id = owner_id(request, item.user_id)
    result = user_lists.delete_one({
        "user_id": item.user_id,
        "media_id": item.media_id,
        "media_type": item.media_type
    })
    
    return {"success": True, "in_list": False, "deleted": result.deleted_count > 0}

@app.get("/api/user/list/check/{user_id}/{media_type}/{media_id}")
def check_in_list(user_id: str, media_type: str, media_id: int, request: Request):
    """Check if item is in user's list"""
    user_id = owner_id(request, user_id)
    existing = user_lists.find_one({
        "user_id": user_id,
        "media_id": media_id,
        "media_type": media_type
    }, {"_id": 0})
    
    return {"in_list": existing is not None}

@app.get("/api/user/list/{user_id}")
def get_user_list(user_id: str, request: Request):
    """Get all items in user's list"""
    user_id = owner_id(request, user_id)
    items = list(user_lists.find({"user_id": user_id}, {"_id": 0}))
    return {"items": items, "count": len(items)}

# =====================
# USER RATING ENDPOINTS
# =====================

@app.post("/api/user/rating")
def set_rating(item: RatingItem, request: Request):
    """Set or update user rating for a media item"""
    item.user_id = owner_id(request, item.user_id)
    if item.rating < 1 or item.rating > 5:
        raise HTTPException(status_code=400, detail="Rating must be between 1 and 5")
    
    user_ratings.update_one(
        {
            "user_id": item.user_id,
            "media_id": item.media_id,
            "media_type": item.media_type
        },
        {
            "$set": {
                "rating": item.rating,
                "updated_at": datetime.now(timezone.utc).isoformat()
            }
        },
        upsert=True
    )
    
    return {"success": True, "rating": item.rating}

@app.get("/api/user/rating/{user_id}/{media_type}/{media_id}")
def get_rating(user_id: str, media_type: str, media_id: int, request: Request):
    """Get user rating for a media item"""
    user_id = owner_id(request, user_id)
    rating = user_ratings.find_one({
        "user_id": user_id,
        "media_id": media_id,
        "media_type": media_type
    }, {"_id": 0})
    
    return {"rating": rating.get("rating") if rating else 0}

# =====================
# USER LIKE ENDPOINTS
# =====================

@app.post("/api/user/like/toggle")
def toggle_like(item: LikeItem, request: Request):
    """Toggle like status for an item"""
    item.user_id = owner_id(request, item.user_id)
    existing = user_likes.find_one({
        "user_id": item.user_id,
        "media_id": item.media_id,
        "media_type": item.media_type
    }, {"_id": 0})
    
    if existing:
        user_likes.delete_one({
            "user_id": item.user_id,
            "media_id": item.media_id,
            "media_type": item.media_type
        })
        return {"success": True, "liked": False, "message": "Like removed"}
    
    user_likes.insert_one({
        "user_id": item.user_id,
        "media_id": item.media_id,
        "media_type": item.media_type,
        "liked_at": datetime.now(timezone.utc).isoformat()
    })
    
    return {"success": True, "liked": True, "message": "Liked"}

@app.get("/api/user/like/check/{user_id}/{media_type}/{media_id}")
def check_like(user_id: str, media_type: str, media_id: int, request: Request):
    """Check if item is liked by user"""
    user_id = owner_id(request, user_id)
    existing = user_likes.find_one({
        "user_id": user_id,
        "media_id": media_id,
        "media_type": media_type
    }, {"_id": 0})
    
    return {"liked": existing is not None}

@app.get("/api/user/likes/{user_id}")
def get_user_likes(user_id: str, request: Request):
    """Get all liked items for user"""
    user_id = owner_id(request, user_id)
    items = list(user_likes.find({"user_id": user_id}, {"_id": 0}))
    return {"items": items, "count": len(items)}

# =====================
# CONTENT VIEWS TRACKING (for automatic Top 10)
# =====================

@app.post("/api/content/view/{media_type}/{tmdb_id}")
async def track_content_view(media_type: str, tmdb_id: int, request: Request):
    """Track a view for content - used to calculate Top 10"""
    if media_type not in ("movie", "tv") or tmdb_id <= 0:
        raise HTTPException(status_code=400, detail="media_type must be 'movie' or 'tv'")
    if not _view_limit.allow(_client_ip(request)):
        return {"success": False, "limited": True}
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    
    # Increment view count for today
    content_views.update_one(
        {"tmdbId": tmdb_id, "type": media_type, "date": today},
        {
            "$inc": {"views": 1},
            "$setOnInsert": {"createdAt": datetime.now(timezone.utc).isoformat()}
        },
        upsert=True
    )
    return {"success": True}

@app.get("/api/public/homepage/genre/{genre_id}")
@cached_response()
async def get_homepage_genre(genre_id: int, media_type: str = "movie", page: int = 1):
    """Get content by genre for infinite scroll sections"""
    endpoint = f"/discover/{media_type}"
    data = await fetch_tmdb_data(endpoint, {"with_genres": genre_id, "page": page, "sort_by": "popularity.desc"})
    
    if not data or "results" not in data:
        return {"items": [], "total": 0, "page": page, "total_pages": 0}
    
    items = []
    for item in data["results"]:
        if is_anime_content(item):
            continue
        tmdb_id = item.get("id")
        items.append({
            "id": tmdb_id,
            "tmdbId": tmdb_id,
            "type": media_type,
            "media_type": media_type,
            "title": item.get("title") or item.get("name"),
            "name": item.get("title") or item.get("name"),
            "poster_path": item.get("poster_path"),
            "backdrop_path": item.get("backdrop_path"),
            "release_date": item.get("release_date") or item.get("first_air_date"),
            "vote_average": item.get("vote_average", 0),
            "popularity": item.get("popularity", 0),
            "genre_ids": item.get("genre_ids", []),
            "overview": item.get("overview")
        })
    
    items = await filter_available(items, limit=len(items) or 1)
    return {
        "items": items,
        "total": data.get("total_results", 0),
        "page": page,
        "total_pages": data.get("total_pages", 0)
    }


# =====================
# ARCHIVE - advanced catalog browsing (filters + sorting on TMDB discover/search, strict Italian filter)
# =====================
ARCHIVE_PAGE_SIZE = 24
ARCHIVE_PROVIDERS = [
    {"id": 8, "name": "Netflix"}, {"id": 119, "name": "Prime Video"}, {"id": 337, "name": "Disney+"},
    {"id": 350, "name": "Apple TV"}, {"id": 1899, "name": "HBO Max"}, {"id": 39, "name": "NOW"},
    {"id": 29, "name": "Sky Go"}, {"id": 531, "name": "Paramount+"}, {"id": 222, "name": "RaiPlay"},
    {"id": 359, "name": "Mediaset Infinity"}, {"id": 109, "name": "TIMVISION"}, {"id": 524, "name": "Discovery+"},
    {"id": 11, "name": "MUBI"}, {"id": 283, "name": "Crunchyroll"}, {"id": 300, "name": "Pluto TV"},
    {"id": 10, "name": "Amazon Video (noleggio)"}, {"id": 2, "name": "Apple TV (noleggio)"},
    {"id": 3, "name": "Google Play"}, {"id": 35, "name": "Rakuten TV"}, {"id": 40, "name": "CHILI"},
]
ARCHIVE_OFFERS = [
    {"key": "flatrate", "label": "In abbonamento"}, {"key": "free", "label": "Gratis"},
    {"key": "ads", "label": "Gratis con pubblicità"}, {"key": "rent", "label": "Noleggio"}, {"key": "buy", "label": "Acquisto"},
]
ARCHIVE_RUNTIMES = {"short": (0, 89), "medium": (90, 120), "long": (121, 999)}
ARCHIVE_RUNTIME_OPTIONS = [
    {"key": "short", "label": "Meno di 90 min"}, {"key": "medium", "label": "Da 90 a 120 min"}, {"key": "long", "label": "Più di 2 ore"},
]
ARCHIVE_LANGUAGES = [
    ("it", "Italiano"), ("en", "Inglese"), ("es", "Spagnolo"), ("fr", "Francese"), ("de", "Tedesco"),
    ("ko", "Coreano"), ("ja", "Giapponese"), ("pt", "Portoghese"), ("tr", "Turco"), ("da", "Danese"),
    ("sv", "Svedese"), ("no", "Norvegese"), ("hi", "Hindi"),
]
ARCHIVE_STATUSES = {"running": "0|2", "ended": "3", "canceled": "4"}
ARCHIVE_STATUS_OPTIONS = [{"key": "running", "label": "In corso"}, {"key": "ended", "label": "Conclusa"}, {"key": "canceled", "label": "Cancellata"}]
ARCHIVE_COUNTRIES = [
    ("IT", "Italia"), ("US", "Stati Uniti"), ("GB", "Regno Unito"), ("FR", "Francia"), ("DE", "Germania"), ("ES", "Spagna"),
    ("KR", "Corea del Sud"), ("JP", "Giappone"), ("CN", "Cina"), ("IN", "India"), ("CA", "Canada"), ("AU", "Australia"),
    ("BR", "Brasile"), ("MX", "Messico"), ("AR", "Argentina"), ("TR", "Turchia"), ("SE", "Svezia"), ("DK", "Danimarca"),
    ("NO", "Norvegia"), ("NL", "Paesi Bassi"), ("BE", "Belgio"), ("IE", "Irlanda"), ("PL", "Polonia"), ("RU", "Russia"),
    ("TH", "Thailandia"), ("HK", "Hong Kong"),
]
ARCHIVE_AGE_GROUPS = {"7": {"T", "6+", "7+"}, "12": {"12+", "13+"}, "14": {"14+"}, "16": {"16+"}, "18": {"18+"}}
ARCHIVE_AGES = [{"key": k, "label": f"{k}+"} for k in ("7", "12", "14", "16", "18")]
# Views = real plays recorded by Dove Guardarlo users (content_views collection)
ARCHIVE_VIEWS = [{"key": v, "label": lbl} for v, lbl in ((25000, "25K+"), (50000, "50K+"), (75000, "75K+"), (100000, "100K+"), (200000, "200K+"),
                                                          (500000, "500K+"), (1000000, "1M+"), (2000000, "2M+"), (5000000, "5M+"), (10000000, "10M+"))]
# Quality is a transparent heuristic: CAM = in cinemas < 30 days and not on any Italian streaming service, TS = 30-60 days, SD = before 1995, HD = everything else
ARCHIVE_QUALITY_DAYS = {"cam": (0, 30), "ts": (30, 60)}
ARCHIVE_SD_BEFORE = "1995-01-01"
ARCHIVE_SORTS = [
    {"key": "popularity", "label": "Popolarità"}, {"key": "release", "label": "Data di uscita"}, {"key": "added", "label": "Data di aggiunta"},
    {"key": "rating", "label": "Valutazione"}, {"key": "votes", "label": "Più votati"}, {"key": "title", "label": "Titolo A-Z"},
]
# Qualità reale: «4K» = il titolo ha un'offerta 4K in Italia su una piattaforma ufficiale (JustWatch,
# vedi services/uhd_titles.py); «HD» = tutti i titoli disponibili (le piattaforme sono almeno in HD).
ARCHIVE_QUALITIES = [{"key": "4k", "label": "4K Ultra HD"}, {"key": "hd", "label": "HD"}]


@app.get("/api/public/archive/options")
async def get_archive_options():
    """Option lists for the Archive filter bar."""
    year_now = datetime.now(timezone.utc).year
    genres = [{"id": s["genre_id"], "name": s["name"]} for s in AVAILABLE_SECTIONS if s["section_type"] == "genre" and not s.get("origin_country")]
    return {
        "types": [{"key": "movie", "label": "Film"}, {"key": "tv", "label": "Serie TV"}],
        "genres": genres,
        "countries": [{"key": c, "label": n} for c, n in ARCHIVE_COUNTRIES],
        "years": [{"key": str(y), "label": str(y)} for y in range(year_now, 1979, -1)] + [{"key": f"{d}s", "label": f"Anni {str(d)[2:]}"} for d in (1970, 1960, 1950)],
        "ratings": [{"key": r, "label": f"{r} stell{'a' if r == 1 else 'e'}"} for r in range(10, 0, -1)],
        "views": ARCHIVE_VIEWS,
        "providers": [{"key": p["id"], "label": p["name"]} for p in ARCHIVE_PROVIDERS],
        "ages": ARCHIVE_AGES,
        "qualities": ARCHIVE_QUALITIES,
        "offers": ARCHIVE_OFFERS,
        "runtimes": ARCHIVE_RUNTIME_OPTIONS,
        "languages": [{"key": k, "label": v} for k, v in ARCHIVE_LANGUAGES],
        "statuses": ARCHIVE_STATUS_OPTIONS,
        "sorts": ARCHIVE_SORTS,
    }


def _archive_item(raw: dict, mtype: str) -> dict:
    return {
        "tmdbId": raw.get("id"), "type": mtype,
        "title": raw.get("title") or raw.get("name"), "overview": raw.get("overview", ""),
        "poster_path": raw.get("poster_path"), "backdrop_path": raw.get("backdrop_path"),
        "release_date": raw.get("release_date") or raw.get("first_air_date") or "",
        "vote_average": raw.get("vote_average") or 0, "vote_count": raw.get("vote_count") or 0,
        "popularity": raw.get("popularity") or 0,
        "genre_ids": raw.get("genre_ids") or [g.get("id") for g in raw.get("genres") or []],
        "origin_country": raw.get("origin_country") or [c.get("iso_3166_1") for c in raw.get("production_countries") or []],
    }


def _archive_sort_key(sort: str):
    return {
        "release": lambda i: i.get("release_date") or "",
        "rating": lambda i: (i.get("vote_average") or 0, i.get("vote_count") or 0),
        "votes": lambda i: i.get("vote_count") or 0,
        "title": lambda i: (i.get("title") or "").lower(),
        "added": lambda i: i.get("added_at") or "",
    }.get(sort, lambda i: i.get("popularity") or 0)


def _year_bounds(year: Optional[str]):
    if not year:
        return None, None
    if year.endswith("s"):
        d = int(year[:-1])
        return f"{d}-01-01", f"{d + 9}-12-31"
    return f"{year}-01-01", f"{year}-12-31"


def _rating_threshold(rating) -> float:
    return 9.5 if rating and rating >= 10 else float(rating or 0)


def _archive_post_filter(items: list, genre, country, year, rating) -> list:
    lo, hi = _year_bounds(year)
    wanted = set(x for x in genre_pair(genre) if x) if genre else None
    out = []
    for i in items:
        if wanted and not wanted.intersection(i.get("genre_ids") or []):
            continue
        if country and country not in (i.get("origin_country") or []):
            continue
        if lo and not (lo <= (i.get("release_date") or "") <= hi):
            continue
        if rating and (i.get("vote_average") or 0) < _rating_threshold(rating):
            continue
        out.append(i)
    return out


def _discover_params(mtype: str, page: int, genre, country, year, rating, provider, sort, quality,
                     offer=None, runtime=None, lang=None, status=None) -> Optional[dict]:
    today = datetime.now(timezone.utc).date()
    date_field = "primary_release_date" if mtype == "movie" else "first_air_date"
    p = {"page": page, "include_adult": "false", "vote_count.gte": 200 if sort == "rating" else 0}
    p["sort_by"] = {
        "popularity": "popularity.desc", "release": f"{date_field}.desc", "rating": "vote_average.desc",
        "votes": "vote_count.desc", "title": ("title.asc" if mtype == "movie" else "name.asc"),
    }.get(sort, "popularity.desc")
    if sort == "release":
        p[f"{date_field}.lte"] = today.isoformat()
    if genre:
        movie_gid, tv_gid = genre_pair(genre)
        gid = movie_gid if mtype == "movie" else tv_gid
        if not gid:
            return None
        p["with_genres"] = gid
    if country:
        p["with_origin_country"] = country
    lo, hi = _year_bounds(year)
    if lo:
        p[f"{date_field}.gte"], p[f"{date_field}.lte"] = lo, min(hi, p.get(f"{date_field}.lte", hi))
    if rating:
        p["vote_average.gte"] = _rating_threshold(rating)
        p["vote_count.gte"] = max(p["vote_count.gte"], 50)
    if provider:
        p["with_watch_providers"], p["watch_region"] = provider, "IT"
    if offer in {o["key"] for o in ARCHIVE_OFFERS}:
        p["with_watch_monetization_types"], p["watch_region"] = offer, "IT"
    if runtime in ARCHIVE_RUNTIMES:
        lo_rt, hi_rt = ARCHIVE_RUNTIMES[runtime]
        if mtype == "tv":  # serie: durata dell'episodio
            lo_rt, hi_rt = {"short": (0, 30), "medium": (31, 50), "long": (51, 999)}[runtime]
        p["with_runtime.gte"], p["with_runtime.lte"] = lo_rt, hi_rt
    if lang:
        p["with_original_language"] = lang
    if status in ARCHIVE_STATUSES:
        if mtype != "tv":
            return None
        p["with_status"] = ARCHIVE_STATUSES[status]
    if quality in ARCHIVE_QUALITY_DAYS:
        if mtype != "movie":
            return None
        d_hi, d_lo = ARCHIVE_QUALITY_DAYS[quality]
        p[f"{date_field}.gte"] = (today - timedelta(days=d_lo)).isoformat()
        p[f"{date_field}.lte"] = (today - timedelta(days=d_hi)).isoformat()
    elif quality == "sd":
        p[f"{date_field}.lte"] = min(ARCHIVE_SD_BEFORE, p.get(f"{date_field}.lte", ARCHIVE_SD_BEFORE))
    return p


async def _has_it_offer(item: dict) -> bool:
    data = await fetch_tmdb_data(f"/{item['type']}/{item['tmdbId']}/watch/providers")
    offers = ((data or {}).get("results") or {}).get("IT") or {}
    return any(offers.get(k) for k in ("flatrate", "ads", "free", "rent", "buy"))


async def _apply_quality(items: list, quality: Optional[str]) -> list:
    """Heuristic video quality (no real source exists): see ARCHIVE_QUALITY_DAYS / ARCHIVE_SD_BEFORE."""
    if not quality:
        return items
    today = datetime.now(timezone.utc).date()
    recent_from = (today - timedelta(days=60)).isoformat()
    if quality == "sd":
        return [i for i in items if (i.get("release_date") or "9999") < ARCHIVE_SD_BEFORE]
    if quality in ARCHIVE_QUALITY_DAYS:
        d_hi, d_lo = ARCHIVE_QUALITY_DAYS[quality]
        lo, hi = (today - timedelta(days=d_lo)).isoformat(), (today - timedelta(days=d_hi)).isoformat()
        window = [i for i in items if i.get("type") == "movie" and lo <= (i.get("release_date") or "") <= hi]
        flags = await asyncio.gather(*(_has_it_offer(i) for i in window))
        return [i for i, on_streaming in zip(window, flags) if not on_streaming]
    # hd: everything except very recent cinema-only titles and pre-1995 titles
    keep, recent = [], []
    for i in items:
        rd = i.get("release_date") or ""
        if rd < ARCHIVE_SD_BEFORE and rd:
            continue
        (recent if rd >= recent_from else keep).append(i)
    flags = await asyncio.gather(*(_has_it_offer(i) for i in recent))
    return keep + [i for i, on_streaming in zip(recent, flags) if on_streaming]


async def _archive_from_ids(docs: list, total: int, page: int, batch: int, genre, country, year, rating, provider) -> tuple:
    """Build archive items from a list of {type, tmdbId} docs (added / views orderings) using TMDB details."""
    async def details(doc):
        data = await fetch_tmdb_data(f"/{doc['type']}/{doc['tmdbId']}", {"append_to_response": "watch/providers"})
        if not data:
            return None
        item = _archive_item(data, doc["type"])
        if is_anime_content({**data, "genre_ids": item["genre_ids"], "origin_country": item["origin_country"]}):
            return None
        if provider:
            offers = ((data.get("watch/providers") or {}).get("results") or {}).get("IT") or {}
            ids = {o.get("provider_id") for k in ("flatrate", "ads", "free") for o in offers.get(k) or []}
            wanted_ids = {int(x) for x in str(provider).split("|") if x.strip().isdigit()}
            if not ids & wanted_ids:
                return None
        if "views" in doc:
            item["views"] = doc["views"]
        if doc.get("added_at"):
            item["added_at"] = doc["added_at"]
        return item

    items = [i for i in await asyncio.gather(*(details(d) for d in docs)) if i]
    return _archive_post_filter(items, genre, country, year, rating), total, (page * batch) < total


async def _archive_uhd(types: list, page: int, genre, country, year, rating, provider) -> tuple:
    """Solo titoli con un'offerta 4K reale in Italia, nell'ordine di popolarità di JustWatch."""
    doc = db["uhd_titles"].find_one({"_id": "it"}) or {}
    keys = [k for k in doc.get("keys") or [] if k.split(":")[0] in types]
    batch = ARCHIVE_PAGE_SIZE * (5 if any([genre, country, year, rating, provider]) else 1)
    chunk = keys[(page - 1) * batch: page * batch]
    docs = [{"type": k.split(":")[0], "tmdbId": int(k.split(":")[1])} for k in chunk]
    return await _archive_from_ids(docs, len(keys), page, batch, genre, country, year, rating, provider)


async def _archive_added(types: list, page: int, genre, country, year, rating, provider) -> tuple:
    """Titoli aggiunti piu' di recente al catalogo gestito dall'admin."""
    q = {"type": {"$in": types}}
    total = contents.count_documents(q)
    batch = ARCHIVE_PAGE_SIZE * (2 if any([genre, country, year, rating, provider]) else 1)
    docs = list(contents.find(q, {"_id": 0, "type": 1, "tmdbId": 1}).sort([("createdAt", -1), ("tmdbId", -1)]).skip((page - 1) * batch).limit(batch))
    return await _archive_from_ids(docs, total, page, batch, genre, country, year, rating, provider)


async def _archive_by_views(types: list, min_views: int, page: int, genre, country, year, rating, provider) -> tuple:
    """Titles watched at least `min_views` times by Dove Guardarlo users, most viewed first."""
    q = {"type": {"$in": types}, "views": {"$gte": min_views}}
    total = content_views.count_documents(q)
    batch = ARCHIVE_PAGE_SIZE * 2
    docs = list(content_views.find(q, {"_id": 0}).sort([("views", -1), ("updatedAt", -1)]).skip((page - 1) * batch).limit(batch))
    return await _archive_from_ids(docs, total, page, batch, genre, country, year, rating, provider)


@app.get("/api/public/archive")
async def get_archive(  # provider: un id o più id separati da «|» (le mie piattaforme)
    hls_only: bool = False, q: Optional[str] = None, type: str = "all", genre: Optional[int] = None, country: Optional[str] = None,
    year: Optional[str] = None, rating: Optional[int] = None, views: Optional[int] = None, provider: Optional[str] = None,
    age: Optional[str] = None, quality: Optional[str] = None, sort: str = "popularity", page: int = 1,
    offer: Optional[str] = None, runtime: Optional[str] = None, lang: Optional[str] = None, status: Optional[str] = None,
):
    """Filtered, sorted, paginated catalog."""
    types = ["movie", "tv"] if type not in ("movie", "tv") else [type]
    if status:
        types = ["tv"]
    page = max(1, page)
    total_estimate, has_more = 0, False

    if hls_only and not any((views, offer, runtime, lang, status)):
        docs = [x for x in _torrent_sources.hls_catalog(db) if x["type"] in types
                and (not q or q.casefold() in x["title"].casefold())
                and (quality != "4k" or x["height"] >= 2160)
                and (quality != "hd" or x["height"] >= 720)
                and (quality != "sd" or 0 < x["height"] < 720)]
        start = (page - 1) * ARCHIVE_PAGE_SIZE
        items, total_estimate, has_more = await _archive_from_ids(
            docs[start:start + ARCHIVE_PAGE_SIZE], len(docs), page, ARCHIVE_PAGE_SIZE,
            genre, country, year, rating, provider)
        items.sort(key=_archive_sort_key(sort), reverse=sort != "title")
    elif quality == "4k" and not q:
        items, total_estimate, has_more = await _archive_uhd(types, page, genre, country, year, rating, provider)
        if sort != "popularity":
            items.sort(key=_archive_sort_key(sort), reverse=sort != "title")
    elif views:
        items, total_estimate, has_more = await _archive_by_views(types, views, page, genre, country, year, rating, provider)
        if sort != "popularity":
            items.sort(key=_archive_sort_key(sort), reverse=sort != "title")
    elif sort == "added" and not q:
        items, total_estimate, has_more = await _archive_added(types, page, genre, country, year, rating, provider)
    elif q:
        results = await asyncio.gather(*(fetch_tmdb_data(f"/search/{t}", {"query": q, "page": page, "include_adult": "false"}) for t in types))
        items = []
        for t, data in zip(types, results):
            items += [_archive_item(r, t) for r in (data or {}).get("results") or [] if not is_anime_content(r)]
            total_estimate += (data or {}).get("total_results") or 0
            has_more = has_more or page < ((data or {}).get("total_pages") or 0)
        items = _archive_post_filter(items, genre, country, year, rating)  # provider filter not applicable to text search
        items.sort(key=_archive_sort_key(sort), reverse=sort != "title")
    else:
        pages = 3 if (age or quality) else 2
        plans = [(t, _discover_params(t, page, genre, country, year, rating, provider, sort, quality, offer, runtime, lang, status)) for t in types]
        plans = [(t, p) for t, p in plans if p]
        results = await asyncio.gather(*(fetch_tmdb_pages(f"/discover/{t}", p, pages=pages) for t, p in plans))
        firsts = await asyncio.gather(*(fetch_tmdb_data(f"/discover/{t}", {**p, "page": 1}) for t, p in plans))
        items = []
        for (t, _), data, first in zip(plans, results, firsts):
            items += [_archive_item(r, t) for r in (data or {}).get("results") or [] if not is_anime_content(r)]
            total_estimate += (first or {}).get("total_results") or 0
            has_more = has_more or (page * pages) < min(500, (first or {}).get("total_pages") or 0)
        if len(plans) > 1:
            items.sort(key=_archive_sort_key(sort), reverse=sort != "title")

    if hls_only:
        allowed = {(x["type"], x["tmdbId"]) for x in _torrent_sources.hls_catalog(db)}
        items = [i for i in items if (i["type"], i["tmdbId"]) in allowed]
    elif quality == "4k" and q:
        uhd = set((db["uhd_titles"].find_one({"_id": "it"}) or {}).get("keys") or [])
        items = [i for i in items if f"{i.get('type')}:{i.get('tmdbId')}" in uhd]
    elif quality not in ("4k", "hd"):
        items = await _apply_quality(items, quality)
    if not hls_only:
        items = await filter_available(items, limit=ARCHIVE_PAGE_SIZE * 2)
    items = await enrich_items(items)
    if age in ARCHIVE_AGE_GROUPS:
        items = [i for i in items if i.get("certification") in ARCHIVE_AGE_GROUPS[age]]
    return {"items": items[:ARCHIVE_PAGE_SIZE], "page": page, "hasMore": has_more, "total_estimate": total_estimate, "sort": sort}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)


# =====================
# SUPPORT MODULE: admin user management, forced password reset, tickets, notifications
# =====================
import support as _support  # noqa: E402
import coming_soon as _coming_soon  # noqa: E402
_support.register(app, db, get_current_user, get_current_admin, JWT_SECRET, log_admin_action, issue_user_token)
_premium.register(app, db, get_current_user, get_current_admin, log_admin_action, fetch_tmdb_data, enrich_items, _support.notify)
# Home bootstrap: registrazione esplicita e idempotente. In passato dipendeva
# solo dall'hook in services/__init__ dentro premium.register: se quell'hook
# non partiva o falliva prima, /api/public/home-bootstrap rispondeva 404.
for _home_module, _home_installer in (
    ("services.home_bootstrap", "install_home_bootstrap"),
    ("services.home_bootstrap_fast", "install_home_bootstrap_fast"),
):
    try:
        import importlib as _importlib
        getattr(_importlib.import_module(_home_module), _home_installer)(app)
    except Exception as _home_exc:  # l'altra variante deve comunque registrarsi
        logger.error("registrazione %s non riuscita: %s", _home_module, _home_exc)
# Sicurezza degli account, inviti monouso e ruoli admin: registrati qui, in modo esplicito
# (in passato dipendevano da sitecustomize.py, che su Render non viene caricato).
import sys as _sys  # noqa: E402
from services.security import Security, password_problem  # noqa: E402
from services.security_api import register_security_api  # noqa: E402
from services.invites import register_invites  # noqa: E402
from services.admin_permissions import register_admin_permissions  # noqa: E402
_this = _sys.modules[__name__]
SITE_URL = os.environ.get("PUBLIC_SITE_URL", "https://doveguardarlo.eu")
account_security = Security(db, bcrypt)
register_security_api(app, _this, account_security)
create_access_link = register_invites(app, _this, account_security, SITE_URL)
authorize_admin, effective_admin_permissions = register_admin_permissions(app, _this, account_security)
from services.site_stats import register_site_stats  # noqa: E402
register_site_stats(app, _this)
from services.tmdb_proxy import register_tmdb_proxy  # noqa: E402
register_tmdb_proxy(app, _this)
from services.watch_videos import register_watch_videos  # noqa: E402
register_watch_videos(app, _this)
from services.title_requests import register_title_requests  # noqa: E402
register_title_requests(app, _this, notify=_support.notify)
from services.client_errors import register_client_errors  # noqa: E402
register_client_errors(app)
try:
    _hardening = account_security.harden_admin_accounts(SITE_URL, create_access_link)
    if _hardening["locked"] or _hardening["revoked"]:
        logger.warning("SICUREZZA: %s", _hardening)
except Exception as _exc:  # non deve impedire l'avvio del sito
    logger.error("messa in sicurezza degli account admin non riuscita: %s", _exc)
_coming_soon.register(app, db, get_current_admin, log_admin_action, fetch_tmdb_data, enrich_items, _support.notify)
_player.init_player(db, get_setting, set_setting)
import torrent_sources as _torrent_sources  # noqa: E402  (WebTorrent: modulo separato e disattivabile)
_torrent_sources.register(app, db, get_current_admin, get_setting, set_setting, fetch_tmdb_data)
app.include_router(_player.router)
import justwatch_offers as _justwatch_offers  # noqa: E402
_justwatch_offers.register(app)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("server:app", host="0.0.0.0", port=8001, reload=True)