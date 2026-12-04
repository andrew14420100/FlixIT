"""Fornitore automatico di sorgenti torrent: Internet Archive (archive.org), API ufficiali.

Quando il player chiede una sorgente per un film:
  1. legge da TMDB titolo originale, anno e codice IMDb del film;
  2. cerca su Internet Archive (Advanced Search API) per codice IMDb e poi per titolo + anno;
  3. legge i metadati dell'elemento (Metadata API) e controlla che sia autorizzato alla
     distribuzione: licenza Creative Commons che permette la redistribuzione, pubblico dominio
     dichiarato, oppure collezione di film di pubblico dominio curata dall'Archive;
  4. prende il file .torrent ufficiale dell'elemento, ne calcola l'infohash e sceglie il video MP4;
  5. restituisce la sorgente al registro: il player la passa a WebTorrent come le altre.

Nessun magnet scritto a mano. I risultati (anche quelli negativi) restano in cache nella
collezione MongoDB `torrent_auto_sources`, così la ricerca non si ripete a ogni visita.
"""
import asyncio
import base64
import hashlib
import logging
import os
import re
import time
import unicodedata
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import quote

import httpx

logger = logging.getLogger("torrent_archive")

SEARCH_URL = "https://archive.org/advancedsearch.php"
METADATA_URL = "https://archive.org/metadata/"
DOWNLOAD_URL = "https://archive.org/download/"
POSITIVE_TTL = 7 * 24 * 3600
NEGATIVE_TTL = 3 * 24 * 3600
LOOKUP_BUDGET_SECONDS = 25.0

# Collezioni dell'Archive dedicate a film di pubblico dominio.
PUBLIC_DOMAIN_COLLECTIONS = {"feature_films", "prelinger", "publicdomainmovies", "silent_films"}
# Licenze che permettono di redistribuire anche su un sito con abbonamento (niente NC).
ALLOWED_LICENSE = re.compile(
    r"creativecommons\.org/(publicdomain/(zero|mark)|licenses/(by|by-sa|by-nd)/)", re.I
)
VIDEO_FORMAT_RANK = {"h.264": 0, "mpeg4": 1, "512kb mpeg4": 2, "h.264 ia": 3}


def _norm(text) -> str:
    text = unicodedata.normalize("NFKD", str(text or ""))
    text = "".join(ch for ch in text if not unicodedata.combining(ch)).casefold()
    return re.sub(r"[^a-z0-9]+", "", text)


def _as_list(value) -> list:
    if value is None:
        return []
    return value if isinstance(value, list) else [value]


# --- infohash del file .torrent (BEP3: SHA-1 del dizionario "info" bencodificato) ---
def _bspan(data: bytes, i: int) -> int:
    c = data[i:i + 1]
    if c == b"i":
        return data.index(b"e", i) + 1
    if c in (b"l", b"d"):
        i += 1
        while data[i:i + 1] != b"e":
            i = _bspan(data, i)
        return i + 1
    colon = data.index(b":", i)
    return colon + 1 + int(data[i:colon])


def info_hash_of(torrent: bytes) -> str:
    if torrent[:1] != b"d":
        raise ValueError("torrent non valido")
    i = 1
    while torrent[i:i + 1] != b"e":
        key_end = _bspan(torrent, i)
        key = torrent[torrent.index(b":", i) + 1:key_end]
        value_end = _bspan(torrent, key_end)
        if key == b"info":
            return hashlib.sha1(torrent[key_end:value_end]).hexdigest()
        i = value_end
    raise ValueError("dizionario info mancante")


def authorization(meta: dict) -> Optional[str]:
    """Motivo per cui l'elemento è distribuibile, oppure None."""
    md = meta.get("metadata") or {}
    license_url = " ".join(_as_list(md.get("licenseurl")))
    if license_url:
        if ALLOWED_LICENSE.search(license_url):
            return "Licenza " + license_url.strip()
        return None  # licenza presente ma restrittiva (es. NC): non usare
    rights = " ".join(_as_list(md.get("rights"))).lower()
    if "public domain" in rights or "pubblico dominio" in rights:
        return "Pubblico dominio (dichiarato su Internet Archive)"
    collections = {c.lower() for c in _as_list(md.get("collection"))}
    hit = collections & PUBLIC_DOMAIN_COLLECTIONS
    if hit:
        return "Pubblico dominio (Internet Archive, collezione " + sorted(hit)[0] + ")"
    return None


def _pick_video(files: list) -> Optional[dict]:
    best, best_key = None, None
    for f in files:
        name = str(f.get("name") or "")
        if not name.lower().endswith((".mp4", ".m4v")):
            continue
        fmt = str(f.get("format") or "").lower()
        rank = VIDEO_FORMAT_RANK.get(fmt, 5)
        size = int(f.get("size") or 0)
        key = (rank, -size)
        if best_key is None or key < best_key:
            best, best_key = f, key
    return best


ALL_FEED = {"kind": "ia_all", "value": "*", "label": "Internet Archive (tutto l'archivio)"}


def parse_feed_input(text: str):
    """Da quello che scrive l'admin a (tipo, valore). Accetta l'indirizzo di una collezione
    (https://archive.org/details/feature_films), il suo nome, oppure creator:Nome."""
    raw = str(text or "").strip()
    if not raw:
        return None
    if raw.lower().startswith("creator:"):
        name = raw.split(":", 1)[1].strip().strip('"')
        return ("ia_creator", name) if name else None
    m = re.match(r"^https?://(www\.)?archive\.org/details/([^/?#]+)", raw, re.I)
    ident = m.group(2) if m else raw
    if ident.startswith("@"):
        return None  # gli account personali non sono cercabili in modo affidabile dalle API
    if not re.match(r"^[A-Za-z0-9._-]{2,100}$", ident):
        return None
    return ("ia_collection", ident)


class InternetArchiveProvider:
    name = "internet-archive"

    def __init__(self, db, fetch_tmdb, source_cls):
        self._col = db["torrent_auto_sources"]
        self.feeds = db["torrent_auto_feeds"]
        try:
            # La ricerca su tutto l'archivio è una fonte come le altre: c'è di serie, si può spegnere.
            if self.feeds.count_documents({}) == 0:
                self.feeds.insert_one(dict(ALL_FEED, enabled=True, created_at=datetime.now(timezone.utc)))
        except Exception:
            pass
        self._fetch_tmdb = fetch_tmdb
        self._source_cls = source_cls
        self._mem: dict = {}  # (media_type, tmdb_id) -> (checked_at, source|None)
        self.by_hash: dict = {}  # info_hash -> TorrentSource (per il ponte)
        self._locks: dict = {}
        self._http = httpx.AsyncClient(
            timeout=httpx.Timeout(8.0), follow_redirects=True,
            headers={"User-Agent": "doveguardarlo/2.7 (+https://doveguardarlo.eu; torrent lookup; contatto: amministratore del sito)"},
        )
        try:
            self._col.create_index([("key", 1)], unique=True)
            self._col.create_index([("info_hash", 1)])
        except Exception:
            pass

    def active_feeds(self) -> list:
        try:
            return list(self.feeds.find({"enabled": True}))
        except Exception:
            return []

    def clear_cache(self):
        """Dopo ogni modifica alle fonti si rifanno le ricerche con le fonti nuove."""
        self._mem.clear()
        self.by_hash.clear()
        try:
            self._col.delete_many({})
        except Exception:
            pass

    async def check_feed(self, kind: str, value: str) -> Optional[str]:
        """Verifica che la fonte esista e restituisce il nome da mostrare."""
        if kind == "ia_collection":
            # Solo la scheda della collezione (/metadata/<id>/metadata): l'elenco dei file può essere enorme.
            res = await self._http.get(METADATA_URL + value + "/metadata")
            md = ((res.json() or {}).get("result") or {}) if res.status_code == 200 else {}
            if not md:
                return None
            title = _as_list(md.get("title"))
            return (str(title[0]) if title else value)[:120]
        if kind == "ia_creator":
            rows = await self._search(f'mediatype:movies AND creator:("{value.replace(chr(34), " ")}")')
            return ("Autore: " + value)[:120] if rows else None
        return None

    @staticmethod
    def _scope(feeds: list) -> Optional[str]:
        if any(f.get("kind") == "ia_all" for f in feeds):
            return ""
        parts = []
        cols = [f["value"] for f in feeds if f.get("kind") == "ia_collection"]
        if cols:
            parts.append("collection:(" + " OR ".join(cols) + ")")
        for f in feeds:
            if f.get("kind") == "ia_creator":
                parts.append('creator:("' + f["value"].replace('"', " ") + '")')
        return " AND (" + " OR ".join(parts) + ")" if parts else None

    @staticmethod
    def _feed_for(meta: dict, feeds: list):
        md = meta.get("metadata") or {}
        cols = {c.lower() for c in _as_list(md.get("collection"))}
        creators = {_norm(c) for c in _as_list(md.get("creator"))}
        for f in feeds:
            if f.get("kind") == "ia_collection" and f["value"].lower() in cols:
                return f
            if f.get("kind") == "ia_creator" and _norm(f["value"]) in creators:
                return f
        return next((f for f in feeds if f.get("kind") == "ia_all"), feeds[0] if feeds else None)

    @staticmethod
    def enabled() -> bool:
        return os.environ.get("FLIXIT_TORRENT_ARCHIVE", "").strip().lower() not in {"0", "off", "false", "no"}

    # --- cache ---
    def _remember(self, key, source, persist=True, doc=None):
        self._mem[key] = (time.time(), source)
        if source is not None:
            self.by_hash[source.info_hash] = source
        if persist:
            try:
                self._col.update_one(
                    {"key": f"{key[0]}:{key[1]}"},
                    {"$set": {
                        "key": f"{key[0]}:{key[1]}",
                        "found": source is not None,
                        "info_hash": source.info_hash if source else None,
                        "source": source.model_dump() if source else None,
                        "details": doc or {},
                        "feed_id": ((doc or {}).get("chosen") or {}).get("feed_id"),
                        "checked_at": datetime.now(timezone.utc),
                    }},
                    upsert=True,
                )
            except Exception as exc:
                logger.warning("cache torrent_auto_sources non scritta: %s", exc)

    def _cached(self, key):
        hit = self._mem.get(key)
        if hit:
            ttl = POSITIVE_TTL if hit[1] is not None else NEGATIVE_TTL
            if time.time() - hit[0] < ttl:
                return True, hit[1]
        try:
            doc = self._col.find_one({"key": f"{key[0]}:{key[1]}"}, {"_id": 0})
        except Exception:
            doc = None
        if doc and isinstance(doc.get("checked_at"), datetime):
            checked = doc["checked_at"]
            if checked.tzinfo is None:
                checked = checked.replace(tzinfo=timezone.utc)
            age = (datetime.now(timezone.utc) - checked).total_seconds()
            ttl = POSITIVE_TTL if doc.get("found") else NEGATIVE_TTL
            if age < ttl:
                source = self._source_cls(**doc["source"]) if doc.get("found") and doc.get("source") else None
                self._remember(key, source, persist=False)
                return True, source
        return False, None

    def source_by_hash(self, info_hash: str):
        info_hash = info_hash.lower()
        if info_hash in self.by_hash:
            return self.by_hash[info_hash]
        try:
            doc = self._col.find_one({"info_hash": info_hash, "found": True}, {"_id": 0, "source": 1})
        except Exception:
            doc = None
        if doc and doc.get("source"):
            source = self._source_cls(**doc["source"])
            self.by_hash[info_hash] = source
            return source
        return None

    # --- ricerca ---
    async def _search(self, query: str) -> list:
        params = [("q", query), ("fl[]", "identifier"), ("fl[]", "title"), ("fl[]", "year"),
                  ("fl[]", "downloads"), ("rows", "15"), ("output", "json"), ("sort[]", "downloads desc")]
        res = await self._http.get(SEARCH_URL, params=params)
        res.raise_for_status()
        return ((res.json() or {}).get("response") or {}).get("docs") or []

    async def _candidates(self, titles: list, year: Optional[int], imdb_id: str, scope: str = "") -> list:
        found, seen = [], set()

        wanted = [w for w in {_norm(t) for t in titles if t} if len(w) >= 4]

        def title_matches(name) -> bool:
            n = _norm(name)
            if not n:
                return False
            # Stesso titolo, oppure uno inizia con l'altro ("Nosferatu" / "Nosferatu, eine Symphonie...").
            return any(n == w or (len(n) >= 6 and w.startswith(n)) or (len(w) >= 6 and n.startswith(w)) for w in wanted)

        def add(rows, by_imdb):
            for row in rows:
                ident = row.get("identifier")
                if not ident or ident in seen:
                    continue
                if not by_imdb:
                    title_ok = title_matches(row.get("title"))
                    row_year = str(row.get("year") or "")[:4]
                    year_ok = not year or not row_year.isdigit() or abs(int(row_year) - year) <= 2
                    if not (title_ok and year_ok):
                        continue
                seen.add(ident)
                found.append(row)

        if imdb_id:
            add(await self._search(f'mediatype:movies AND external-identifier:"urn:imdb:{imdb_id}"{scope}'), True)
        for title in titles:
            if not title:
                continue
            safe = title.replace('"', " ")
            add(await self._search(f'mediatype:movies AND title:("{safe}"){scope}'), False)
            if found:
                break
        return found[:6]

    async def _build(self, ident: str, tmdb_id: int, title: str, feeds: list = None):
        res = await self._http.get(METADATA_URL + ident)
        res.raise_for_status()
        meta = res.json() or {}
        reason = authorization(meta)
        if not reason:
            return None, {"identifier": ident, "skipped": "licenza non compatibile o assente"}
        files = meta.get("files") or []
        torrent_file = next((f.get("name") for f in files if str(f.get("name", "")).endswith("_archive.torrent")), None)
        video = _pick_video(files)
        if not torrent_file or not video:
            return None, {"identifier": ident, "skipped": "manca il .torrent o un video MP4"}
        torrent_url = DOWNLOAD_URL + ident + "/" + torrent_file
        tres = await self._http.get(torrent_url)
        tres.raise_for_status()
        if len(tres.content) > 8 * 1024 * 1024:
            return None, {"identifier": ident, "skipped": "torrent troppo grande"}
        info_hash = info_hash_of(tres.content)
        md = meta.get("metadata") or {}
        feed = self._feed_for(meta, feeds or [])
        source = self._source_cls(
            media_type="movie",
            tmdb_id=tmdb_id,
            title=str(_as_list(md.get("title"))[0] if md.get("title") else title)[:200],
            magnet=f"magnet:?xt=urn:btih:{info_hash}&dn={quote(ident)}",
            file_hint=str(video.get("name")).split("/")[-1],
            license=reason[:120],
            origin=("https://archive.org/details/" + ident)[:300],
            quality="",
            torrent_url=torrent_url,
            webseeds=[DOWNLOAD_URL],
            enabled=True,
        )
        return source, {"identifier": ident, "authorization": reason, "video": video.get("name"),
                        "feed_id": str(feed["_id"]) if feed and feed.get("_id") else None,
                        "feed": feed.get("label") if feed else None}

    async def lookup_async(self, media_type, tmdb_id, season=None, episode=None) -> list:
        if media_type != "movie" or not self.enabled():
            return []
        key = (media_type, int(tmdb_id))
        known, source = self._cached(key)
        if known:
            return [source] if source else []
        lock = self._locks.setdefault(key, asyncio.Lock())
        async with lock:
            known, source = self._cached(key)
            if known:
                return [source] if source else []
            try:
                source, doc = await asyncio.wait_for(self._lookup(int(tmdb_id)), LOOKUP_BUDGET_SECONDS)
            except Exception as exc:  # rete lenta o API cambiata: nessuna cache, si riprova dopo
                logger.warning("ricerca Internet Archive fallita per %s: %s", tmdb_id, exc)
                return []
            self._remember(key, source, doc=doc)
            return [source] if source else []

    async def _lookup(self, tmdb_id: int):
        feeds = self.active_feeds()
        scope = self._scope(feeds)
        if scope is None:
            return None, {"fonti": "nessuna fonte automatica attiva"}
        detail = await self._fetch_tmdb(f"/movie/{tmdb_id}")
        if not detail or not detail.get("id"):
            return None, {"tmdb": "non trovato"}
        original = str(detail.get("original_title") or "")
        # Anche la forma breve del titolo ("Nosferatu" da "Nosferatu, eine Symphonie des Grauens").
        short = re.split(r"[:,(\-–]", original)[0].strip()
        titles = [t for t in dict.fromkeys([original, detail.get("title"), short]) if t]
        year = int(str(detail.get("release_date") or "0")[:4] or 0) or None
        imdb_id = str(detail.get("imdb_id") or "")
        candidates = await self._candidates(titles, year, imdb_id, scope)
        tried = []
        for row in candidates:
            source, doc = await self._build(row["identifier"], tmdb_id, detail.get("title") or "", feeds)
            tried.append(doc)
            if source:
                return source, {"tmdb": {"title": detail.get("title"), "year": year, "imdb": imdb_id}, "chosen": doc, "tried": tried}
        return None, {"tmdb": {"title": detail.get("title"), "year": year, "imdb": imdb_id}, "tried": tried or "nessun risultato"}


# --- Verifica automatica dei diritti per le sorgenti inserite dal pannello admin ---

_ARCHIVE_TORRENT = re.compile(r"^https://(?:www\.)?archive\.org/download/([^/]+)/[^?#]+\.torrent$", re.I)


async def _archive_rights(http: httpx.AsyncClient, ident: str, info_hash: str) -> Optional[dict]:
    """Licenza dell'elemento di Internet Archive, se il suo .torrent ufficiale ha questo infohash."""
    res = await http.get(METADATA_URL + quote(ident))
    if res.status_code != 200:
        return None
    meta = res.json() or {}
    reason = authorization(meta)
    if not reason:
        return None
    files = meta.get("files") or []
    torrent_file = next((f.get("name") for f in files if str(f.get("name", "")).endswith("_archive.torrent")), None)
    if not torrent_file:
        return None
    tres = await http.get(DOWNLOAD_URL + ident + "/" + torrent_file)
    if tres.status_code != 200 or len(tres.content) > 8 * 1024 * 1024:
        return None
    if info_hash_of(tres.content) != info_hash:
        return None  # stesso elemento, ma il magnet non è il suo torrent ufficiale
    return {"license": reason[:120], "origin": ("https://archive.org/details/" + ident)[:300],
            "torrent_url": DOWNLOAD_URL + ident + "/" + torrent_file}


def normalize_btih(value: str) -> Optional[str]:
    """Canonical BEP3 SHA-1: hexadecimal or unpadded base32, same 20 bytes."""
    if not isinstance(value, str):
        return None
    if re.fullmatch(r"[0-9a-fA-F]{40}", value):
        return value.lower()
    if re.fullmatch(r"[A-Za-z2-7]{32}", value):
        return base64.b32decode(value.upper()).hex()
    return None


async def verify_rights(http: httpx.AsyncClient, info_hash: str, torrent_url: str = "", known: dict = None) -> Optional[dict]:
    """Verify content independently of where its magnet was discovered.

    Both standard BTIH encodings are accepted. A source must still match an
    independently verified open-catalog hash or an official, authorized
    Internet Archive torrent. A supplied external URL is not proof of rights.
    """
    info_hash = normalize_btih(info_hash)
    if not info_hash:
        return None
    if known:
        alternate = base64.b32encode(bytes.fromhex(info_hash)).decode("ascii").lower()
        src = known.get(info_hash) or known.get(alternate)
        if src:
            return {"license": src.license, "origin": src.origin, "torrent_url": src.torrent_url}

    async def verify_ident(ident):
        try:
            return await _archive_rights(http, ident, info_hash)
        except Exception:
            logger.info("verifica Internet Archive non riuscita", exc_info=True)
            return None

    # An official direct link can be verified without a redundant search.
    tried = set()
    match = _ARCHIVE_TORRENT.match(torrent_url or "")
    if match:
        ident = match.group(1)
        tried.add(ident)
        found = await verify_ident(ident)
        if found:
            return found

    idents = []
    try:
        res = await http.get(SEARCH_URL, params=[("q", f"btih:{info_hash}"), ("fl[]", "identifier"),
                                                  ("rows", "3"), ("output", "json")])
        if res.status_code == 200:
            for doc in ((res.json() or {}).get("response") or {}).get("docs") or []:
                ident = doc.get("identifier")
                if ident and ident not in tried and ident not in idents:
                    idents.append(ident)
    except Exception:
        logger.info("ricerca per infohash non riuscita", exc_info=True)
    for ident in idents[:3]:
        found = await verify_ident(ident)
        if found:
            return found
    return None
