"""Catalogo doveguardarlo.

Un titolo resta nel catalogo solo se e' disponibile su almeno una piattaforma
ufficiale in Italia (watch providers IT di TMDB: abbonamento, gratis, con
pubblicita', noleggio o acquisto). I titoli solo al cinema o non ancora usciti
vengono esclusi e ricontrollati ogni giorno: appena arrivano su una piattaforma
compaiono da soli. Per ogni titolo si scelgono anche
poster e logo in italiano: poster 'it' (altrimenti quello senza scritte), logo 'it';
se manca il logo italiano si usa quello inglese, poi quello originale o senza lingua
(se non c'e' nessun logo, il sito mostra il titolo in testo).
"""
from __future__ import annotations

import asyncio
import os
import logging
from datetime import datetime, timedelta, timezone

logger = logging.getLogger("italian_catalog")

VERSION = 5
TTL_OK = timedelta(days=7)
# Titoli non ancora su nessuna piattaforma: si ricontrollano ogni giorno.
TTL_NO = timedelta(days=1)
# Titoli senza logo (spesso usciti da poco): si ricontrolla TMDB dopo poche ore.
TTL_NO_LOGO = timedelta(hours=6)
MEM_MAX = 30000
# Tempo massimo che una richiesta utente attende la verifica dei titoli di una riga.
FILTER_WAIT_SECONDS = float(os.environ.get("ITALIAN_FILTER_WAIT_SECONDS", "2.0"))
IMG = "https://image.tmdb.org/t/p/"


def _media_type(value) -> str:
    return "tv" if str(value or "").lower() == "tv" else "movie"


def _item_identity(item):
    if not isinstance(item, dict):
        return None
    raw = item.get("tmdbId") or item.get("tmdb_id") or item.get("id")
    try:
        tmdb_id = int(raw)
    except (TypeError, ValueError):
        return None
    if tmdb_id <= 0:
        return None
    return _media_type(item.get("type") or item.get("media_type")), tmdb_id


def _best_image(images, lang):
    cands = [i for i in (images or []) if i.get("iso_639_1") == lang and i.get("file_path")]
    if not cands:
        return None
    cands.sort(key=lambda i: (-(i.get("vote_average") or 0), -(i.get("vote_count") or 0), -(i.get("width") or 0)))
    return cands[0]["file_path"]


def _best_logo(logos, lang="it"):
    cands = [l for l in (logos or []) if l.get("iso_639_1") == lang and l.get("file_path")]
    if not cands:
        return None
    cands.sort(key=lambda l: (0 if l["file_path"].endswith(".png") else 1, -(l.get("vote_average") or 0), -(l.get("width") or 0)))
    return cands[0]["file_path"]


def _norm(text) -> str:
    import unicodedata
    value = unicodedata.normalize("NFKD", str(text or ""))
    value = "".join(ch for ch in value if not unicodedata.combining(ch)).casefold()
    return "".join(ch for ch in value if ch.isalnum())


def _has_latin(text) -> bool:
    """Vero se il titolo usa lettere latine o non ha lettere (es. \"1917\", \"24\")."""
    import unicodedata
    letters = [ch for ch in str(text or "") if ch.isalpha()]
    if not letters:
        return True
    return any("LATIN" in unicodedata.name(ch, "") for ch in letters)


PROVIDER_OFFERS = ("flatrate", "free", "ads", "rent", "buy")


def _italian_ok(media_type: str, data: dict) -> bool:
    """Nel sito restano solo i titoli disponibili su almeno una piattaforma ufficiale in Italia
    (abbonamento, gratis, con pubblicità, noleggio o acquisto). I film solo al cinema o non ancora
    usciti restano fuori e rientrano da soli quando arrivano su una piattaforma."""
    # Titolo senza lettere latine (hindi, cinese, thai...): nessun titolo italiano.
    if not _has_latin(data.get("title") or data.get("name")):
        return False
    providers = (data.get("watch/providers") or {}).get("results") or {}
    italy = providers.get("IT") or {}
    return any(italy.get(kind) for kind in PROVIDER_OFFERS)


def _fresh(doc: dict) -> bool:
    checked = doc.get("checked_at")
    if not isinstance(checked, datetime):
        return False
    if checked.tzinfo is None:
        checked = checked.replace(tzinfo=timezone.utc)
    ttl = TTL_OK if doc.get("ok") else TTL_NO
    if doc.get("ok") and not doc.get("logo_it"):
        ttl = TTL_NO_LOGO
    return datetime.now(timezone.utc) - checked < ttl


def poster_of(doc):
    if not doc:
        return None
    return doc.get("poster_it") or doc.get("poster_same") or doc.get("poster_clean")


def is_textless(doc) -> bool:
    """Poster senza scritte: il sito ci sovrappone logo o titolo italiano."""
    return bool(doc) and not doc.get("poster_it") and not doc.get("poster_same") and bool(doc.get("poster_clean"))


class ItalianIndex:
    def __init__(self, core):
        self.core = core
        self.col = core.db["italian_index"]
        try:
            self.col.create_index([("type", 1), ("tmdbId", 1)], unique=True)
        except Exception as exc:
            logger.warning("indice italiano: operazione non riuscita (%s)", exc.__class__.__name__)
        self.mem: dict = {}
        self.inflight: dict = {}
        self.tasks: set = set()
        self.sem = asyncio.Semaphore(8)

    def peek(self, media_type, tmdb_id):
        key = (_media_type(media_type), int(tmdb_id))
        doc = self.mem.get(key)
        if doc is not None:
            return doc
        try:
            doc = self.col.find_one({"type": key[0], "tmdbId": key[1]}, {"_id": 0})
        except Exception:
            doc = None
        if doc and doc.get("v") == VERSION and _fresh(doc):
            self._remember(key, doc)
            return doc
        return None

    def _remember(self, key, doc):
        if len(self.mem) > MEM_MAX:
            self.mem.clear()
        self.mem[key] = doc

    async def get(self, media_type, tmdb_id):
        key = (_media_type(media_type), int(tmdb_id))
        doc = self.peek(*key)
        if doc is not None:
            return doc
        pending = self.inflight.get(key)
        if pending is not None:
            return await pending
        future = asyncio.ensure_future(self._compute(*key))
        self.inflight[key] = future
        try:
            return await future
        finally:
            self.inflight.pop(key, None)

    def schedule(self, media_type, tmdb_id):
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        task = loop.create_task(self.get(media_type, tmdb_id))
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)

    async def _compute(self, media_type, tmdb_id):
        extra = "release_dates,watch/providers,images" if media_type == "movie" else "watch/providers,images"
        async with self.sem:
            try:
                # Il risultato resta in MongoDB e in self.mem: la scheda con immagini non serve nella cache TMDB.
                data = await self.core.fetch_tmdb_data(f"/{media_type}/{tmdb_id}", {
                    "append_to_response": extra,
                    "include_image_language": "it,en,null",
                }, cache=False)
            except Exception as exc:
                self.core.logger.warning("indice italiano: TMDB non disponibile per %s/%s (%s)", media_type, tmdb_id, exc.__class__.__name__)
                data = None
        if not data or not data.get("id"):
            # TMDB non raggiungibile: non si blocca il titolo e non si salva nulla.
            return {"type": media_type, "tmdbId": tmdb_id, "ok": True, "transient": True}
        images = data.get("images") or {}
        posters, logos = images.get("posters"), images.get("logos")
        title_it = data.get("title") or data.get("name") or ""
        original = data.get("original_title") or data.get("original_name") or ""
        # Titolo italiano identico all'originale (es. "The Wire", "Spider-Man: Brand New
        # Day"): poster e logo originali riportano gia' il titolo usato in Italia.
        same_title = bool(_norm(title_it)) and _norm(title_it) == _norm(original)
        original_lang = "en" if same_title else None
        poster_it = _best_image(posters, "it")
        poster_same = _best_image(posters, original_lang) if (same_title and not poster_it) else None
        # Logo: italiano; se manca, inglese, poi nella lingua originale, poi senza lingua.
        logo = (
            _best_logo(logos, "it")
            or _best_logo(logos, "en")
            or _best_logo(logos, data.get("original_language"))
            or _best_logo(logos, None)
        )
        doc = {
            "v": VERSION,
            "type": media_type,
            "tmdbId": tmdb_id,
            "ok": _italian_ok(media_type, data),
            "title_it": title_it,
            "same_title": same_title,
            "poster_it": poster_it,
            "poster_same": poster_same,
            "poster_clean": _best_image(posters, None),
            "logo_it": logo,
            "checked_at": datetime.now(timezone.utc),
        }
        try:
            # Scrittura sincrona di pymongo fuori dal ciclo degli eventi.
            await asyncio.to_thread(self.col.update_one, {"type": media_type, "tmdbId": tmdb_id}, {"$set": doc}, upsert=True)
        except Exception as exc:
            self.core.logger.warning("indice italiano: salvataggio non riuscito (%s)", exc.__class__.__name__)
        self._remember((media_type, tmdb_id), doc)
        self._sync_assets(doc)
        return doc

    def _sync_assets(self, doc):
        """Tiene allineata la cache media_assets (letta direttamente da altri moduli)."""
        update = {"logo_path": doc.get("logo_it")}
        poster = poster_of(doc)
        if poster:
            update["poster_path"] = poster
        try:
            self.core.media_assets.update_one({"type": doc["type"], "tmdbId": doc["tmdbId"]}, {"$set": update})
        except Exception as exc:
            logger.warning("indice italiano: operazione non riuscita (%s)", exc.__class__.__name__)


def _maybe_cinema(item) -> bool:
    """Titolo recente o futuro (ultimi ~8 mesi): potrebbe essere ancora solo al cinema."""
    if not isinstance(item, dict):
        return True
    if item.get("upcoming"):
        return True
    raw = str(item.get("release_date") or item.get("first_air_date") or item.get("releaseDate") or "")[:10]
    try:
        released = datetime.strptime(raw, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    except ValueError:
        return False
    return (datetime.now(timezone.utc) - released).days < 240


def apply_item(item: dict, doc) -> dict:
    if not doc or doc.get("transient") or not isinstance(item, dict):
        return item
    poster = poster_of(doc)
    if poster:
        item["poster_path"] = poster
    item["logo_path"] = doc.get("logo_it")
    item["poster_textless"] = is_textless(doc)
    return item


def apply_artwork(result, doc):
    if not isinstance(result, dict) or not doc or doc.get("transient"):
        return result
    result = dict(result)
    poster = poster_of(doc)
    if poster:
        result["poster_url"] = IMG + "w500" + poster
        result["poster_source"] = "tmdb"
    logo = doc.get("logo_it")
    result["logo_url"] = IMG + "w500" + logo if logo else None
    result["logo_source"] = "tmdb" if logo else None
    result["poster_textless"] = is_textless(doc)
    return result


def install_italian_catalog(core, official_resolver=None) -> None:
    """Idempotente: si puo' chiamare piu' volte, riapplica solo cio' che manca."""
    index = getattr(core, "italian_index", None)
    if index is None:
        index = ItalianIndex(core)
        core.italian_index = index

    if not getattr(core.filter_available, "__italian__", False):
        async def filter_available(items, limit: int = 24):
            items = [i for i in (items or []) if i]
            out = []
            step = max(int(limit or 24), 20)
            for start in range(0, len(items), step):
                chunk = items[start:start + step]
                # Attesa limitata: i titoli non ancora verificati entro il tempo si trattano come «non
                # verificabili adesso» (stessa regola di TMDB irraggiungibile) e la verifica continua in
                # background per le richieste successive. Così una riga non aspetta decine di secondi.
                jobs = [asyncio.ensure_future(index.get(*ident)) if ident else None
                        for ident in (_item_identity(i) for i in chunk)]
                live = [j for j in jobs if j is not None]
                if live:
                    await asyncio.wait(live, timeout=FILTER_WAIT_SECONDS)
                docs = []
                for job in jobs:
                    if job is None or not job.done():
                        docs.append(None)
                    elif job.cancelled() or job.exception() is not None:
                        docs.append(None)
                    else:
                        docs.append(job.result())
                for item, doc in zip(chunk, docs):
                    if doc and doc.get("ok") is False:
                        continue
                    if (not doc or doc.get("transient")) and _maybe_cinema(item):
                        # Non verificabile adesso e uscito da poco (o in uscita): meglio
                        # non mostrarlo che rischiare un titolo solo al cinema.
                        continue
                    out.append(apply_item(item, doc))
                    if len(out) >= limit:
                        return out
            return out
        filter_available.__italian__ = True
        core.filter_available = filter_available

    if not getattr(core.is_listed, "__italian__", False):
        def is_listed(media_type, tmdb_id) -> bool:
            try:
                doc = index.peek(media_type, tmdb_id)
            except Exception:
                return True
            if doc is None:
                index.schedule(media_type, tmdb_id)
                return True
            return doc.get("ok") is not False
        is_listed.__italian__ = True
        core.is_listed = is_listed

    if not getattr(core.is_title_listed, "__italian__", False):
        async def is_title_listed(tmdb_id, content_type, cache_hours: int = 24) -> bool:
            doc = await index.get(content_type, tmdb_id)
            return not doc or doc.get("ok") is not False
        is_title_listed.__italian__ = True
        core.is_title_listed = is_title_listed

    current_assets = core.get_media_assets
    if not getattr(current_assets, "__italian__", False):
        async def get_media_assets(media_type, tmdb_id, force: bool = False):
            doc = await current_assets(media_type, tmdb_id, force=force)
            if not doc:
                return doc
            info = await index.get(media_type, tmdb_id)
            if not info or info.get("transient"):
                return doc
            doc = dict(doc)
            poster = poster_of(info)
            if poster:
                doc["poster_path"] = poster
            doc["logo_path"] = info.get("logo_it")
            if doc.get("logo_path") != info.get("logo_it") or (poster and doc.get("poster_path") != poster):
                index._sync_assets(info)
            return doc
        get_media_assets.__italian__ = True
        core.get_media_assets = get_media_assets

    current_enrich = core.enrich_items
    if not getattr(current_enrich, "__italian__", False):
        async def enrich_items(items):
            items = await current_enrich(items)
            for item in items or []:
                ident = _item_identity(item)
                if ident:
                    apply_item(item, index.peek(*ident))
            return items
        enrich_items.__italian__ = True
        core.enrich_items = enrich_items

    if official_resolver is not None:
        current_resolve = official_resolver.resolve
        if not getattr(current_resolve, "__italian__", False):
            async def resolve(media_type, tmdb_id, *args, **kwargs):
                result = await current_resolve(media_type, tmdb_id, *args, **kwargs)
                try:
                    info = await index.get(media_type, tmdb_id)
                except Exception:
                    return result
                return apply_artwork(result, info)
            resolve.__italian__ = True
            official_resolver.resolve = resolve
