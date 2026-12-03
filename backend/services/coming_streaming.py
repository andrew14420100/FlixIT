"""
«In arrivo!»: film e serie che arriveranno a breve sulle piattaforme ufficiali in Italia.

Le informazioni si cercano online su TMDB, in automatico, ogni 6 ore:
- serie nuove delle piattaforme (Netflix, Prime Video, Disney+, Apple TV, HBO Max, Paramount+):
  data della prima puntata;
- nuove stagioni di serie che in Italia sono già su una piattaforma: data del primo episodio;
- film con data di uscita in digitale in Italia (tipo 4 di TMDB), con la piattaforma quando è indicata.
Per ogni titolo si salva la data e la piattaforma, mostrate nella fila, nell'hover e nella pagina del titolo.
"""
import asyncio
import logging
import re
import unicodedata
from datetime import date, datetime, timedelta, timezone

log = logging.getLogger("coming_streaming")

WINDOW_DAYS = 45
REFRESH = timedelta(hours=6)
MAX_ITEMS = 30

# Reti delle piattaforme che pubblicano lo stesso giorno anche in Italia.
NETWORKS = {213: "Netflix", 1024: "Prime Video", 2739: "Disney+", 2552: "Apple TV", 3186: "HBO Max", 4330: "Paramount+"}
# Piattaforme italiane in abbonamento (id dei provider TMDB) per le nuove stagioni.
IT_PROVIDERS = [8, 119, 337, 39, 350, 531, 1899, 222, 359, 109, 2]
# Ordine di preferenza quando un titolo è su più piattaforme.
PREFERRED = ["Netflix", "Prime Video", "Disney+", "Apple TV", "HBO Max", "NOW", "Sky Go", "Paramount+",
             "RaiPlay", "Mediaset Infinity", "Timvision"]
# Talk show, telegiornali e soap: non sono «uscite» da segnalare.
SKIP_GENRES = {10763, 10766, 10767}
COMPANY_PLATFORM = [("netflix", "Netflix"), ("amazon", "Prime Video"), ("apple", "Apple TV"),
                    ("disney+", "Disney+"), ("hbo max", "HBO Max"), ("paramount+", "Paramount+")]


def _norm(text) -> str:
    value = unicodedata.normalize("NFKD", str(text or ""))
    value = "".join(ch for ch in value if not unicodedata.combining(ch)).casefold()
    return re.sub(r"[^a-z0-9]", "", value)


def _clean_platform(name: str) -> str:
    name = (name or "").strip()
    for suffix in (" Standard with Ads", " with Ads", " Amazon Channel", " Apple TV Channel"):
        if name.endswith(suffix):
            name = name[: -len(suffix)].strip()
    return {"Amazon Prime Video": "Prime Video", "Disney Plus": "Disney+", "Paramount Plus": "Paramount+",
            "Apple TV+": "Apple TV", "Apple TV Plus": "Apple TV"}.get(name, name)


# Orario di pubblicazione delle piattaforme (fonti: Centro assistenza Netflix e annunci delle piattaforme):
# (fuso della piattaforma, giorni da aggiungere alla data, ora, minuti).
RELEASE_TIMES = {
    "Netflix": ("America/Los_Angeles", 0, 0, 0),      # mezzanotte del Pacifico = 9:00 in Italia
    "Disney+": ("America/Los_Angeles", 0, 0, 0),      # 9:00 in Italia
    "HBO Max": ("America/Los_Angeles", 0, 0, 0),      # 9:00 in Italia
    "Prime Video": ("UTC", 0, 0, 0),                  # 1:00 in Italia (2:00 con l'ora legale)
    "Apple TV": ("America/Los_Angeles", -1, 18, 0),   # 18:00 del Pacifico la sera prima = 3:00 in Italia
}
ROME = "Europe/Rome"


def _zone(name):
    try:
        from zoneinfo import ZoneInfo
        return ZoneInfo(name)
    except Exception:
        return None


def release_moment(coming: dict):
    """Data e ora esatte (in Italia) in cui la piattaforma pubblica il titolo, se si conoscono."""
    day = _parse((coming or {}).get("date"))
    rule = RELEASE_TIMES.get((coming or {}).get("platform") or "")
    if not day or not rule:
        return None
    zone_name, shift, hour, minute = rule
    local = datetime.combine(day + timedelta(days=shift), datetime.min.time()).replace(hour=hour, minute=minute)
    zone, rome = _zone(zone_name), _zone(ROME)
    if zone is not None and rome is not None:
        return local.replace(tzinfo=zone).astimezone(rome)
    # Senza database dei fusi: ora solare del Pacifico (UTC-8) e italiana (UTC+1).
    offsets = {"UTC": 0, "America/Los_Angeles": -8}
    as_utc = local - timedelta(hours=offsets.get(zone_name, 0))
    return (as_utc + timedelta(hours=1)).replace(tzinfo=timezone(timedelta(hours=1)))


def with_time(coming: dict) -> dict:
    coming = dict(coming or {})
    moment = release_moment(coming)
    if moment:
        coming["at"] = moment.isoformat()
        coming["time"] = moment.strftime("%H:%M")
        coming["date"] = moment.date().isoformat()  # la data italiana (Apple TV: notte tra giovedì e venerdì)
    return coming


def is_released(coming: dict, now=None) -> bool:
    """Vero quando il titolo è già uscito: da quel momento sparisce da «In arrivo!»."""
    now = now or datetime.now(timezone.utc)
    moment = release_moment(coming)
    if moment:
        return now >= moment
    day = _parse((coming or {}).get("date"))
    rome_today = now.astimezone(_zone(ROME) or timezone(timedelta(hours=1))).date()
    return not day or day < rome_today


def _parse(value):
    try:
        return datetime.strptime(str(value or "")[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def _has_latin(text) -> bool:
    letters = [ch for ch in str(text or "") if ch.isalpha()]
    return not letters or any("LATIN" in unicodedata.name(ch, "") for ch in letters)


def install_coming_streaming(app, core):
    col = core.db["coming_streaming"]
    state = {"logos": {}, "logos_at": None, "building": None}
    detail_cache: dict = {}

    def today() -> date:
        return datetime.now(timezone.utc).date()

    async def tmdb(endpoint, params=None):
        try:
            return await core.fetch_tmdb_data(endpoint, dict(params or {})) or {}
        except Exception:
            return {}

    async def provider_logos() -> dict:
        if state["logos"] and state["logos_at"] and datetime.now(timezone.utc) - state["logos_at"] < timedelta(days=1):
            return state["logos"]
        logos = {}
        for kind in ("tv", "movie"):
            data = await tmdb(f"/watch/providers/{kind}", {"watch_region": "IT"})
            for prov in data.get("results") or []:
                name = _clean_platform(prov.get("provider_name"))
                if prov.get("logo_path"):
                    logos.setdefault(_norm(name), prov["logo_path"])
        if logos:
            state["logos"], state["logos_at"] = logos, datetime.now(timezone.utc)
        return logos

    def it_flatrate(data: dict) -> str:
        italy = ((data.get("watch/providers") or {}).get("results") or {}).get("IT") or {}
        offers = sorted(italy.get("flatrate") or [], key=lambda p: p.get("display_priority") or 99)
        names = [n for n in (_clean_platform(p.get("provider_name")) for p in offers) if n]
        if not names:
            return ""
        # La piattaforma che produce la serie, se in Italia c'è anche lì.
        own = network_platform(data)
        if own and own in names:
            return own
        for name in PREFERRED:
            if name in names:
                return name
        return names[0]

    def worth_it(data: dict, coming: dict) -> bool:
        """Solo titoli che interessano in Italia: niente talk show e niente schede vuote."""
        genres = {g.get("id") for g in data.get("genres") or []} | set(data.get("genre_ids") or [])
        if genres & SKIP_GENRES:
            return False
        has_overview = bool((data.get("overview") or "").strip())
        if coming.get("what") == "stagione":
            return has_overview and int(data.get("vote_count") or 0) >= 30
        return has_overview or float(data.get("popularity") or 0) >= 8

    def network_platform(data: dict) -> str:
        for net in data.get("networks") or []:
            if net.get("id") in NETWORKS:
                return NETWORKS[net["id"]]
        return ""

    def base_item(kind: str, data: dict) -> dict:
        title = data.get("title") or data.get("name") or ""
        return {
            "id": data.get("id"), "tmdbId": data.get("id"), "type": kind, "media_type": kind,
            "title": title, "name": title,
            "overview": data.get("overview") or "",
            "poster_path": data.get("poster_path"), "backdrop_path": data.get("backdrop_path"),
            "release_date": data.get("release_date") or data.get("first_air_date") or "",
            "vote_average": data.get("vote_average") or 0,
            "genre_ids": [g.get("id") for g in data.get("genres") or [] if g.get("id")] or data.get("genre_ids") or [],
            "popularity": data.get("popularity") or 0,
            "original_title": data.get("original_title") or data.get("original_name") or "",
        }

    async def tv_coming(tv_id: int, data: dict | None = None, back: int = 3) -> dict | None:
        """Prossima uscita di una serie su una piattaforma: serie nuova o nuova stagione."""
        data = data or await tmdb(f"/tv/{tv_id}", {"append_to_response": "watch/providers"})
        if not data.get("id"):
            return None
        start, end = today() - timedelta(days=back), today() + timedelta(days=WINDOW_DAYS)
        platform = it_flatrate(data) or network_platform(data)
        if not platform:
            return None
        first = _parse(data.get("first_air_date"))
        if first and start <= first <= end:
            return {"date": first.isoformat(), "platform": platform, "what": "serie"}
        for ep in (data.get("next_episode_to_air") or {}, data.get("last_episode_to_air") or {}):
            when = _parse(ep.get("air_date"))
            if when and start <= when <= end and int(ep.get("episode_number") or 0) == 1 and int(ep.get("season_number") or 0) > 1:
                return {"date": when.isoformat(), "platform": platform, "what": "stagione", "season": int(ep["season_number"])}
        return None

    async def movie_coming(movie_id: int, data: dict | None = None, back: int = 3) -> dict | None:
        """Uscita in digitale in Italia (tipo 4 di TMDB), con la piattaforma se indicata."""
        data = data or await tmdb(f"/movie/{movie_id}", {"append_to_response": "release_dates,watch/providers"})
        if not data.get("id"):
            return None
        start, end = today() - timedelta(days=back), today() + timedelta(days=WINDOW_DAYS)
        best = None
        for country in (data.get("release_dates") or {}).get("results") or []:
            if country.get("iso_3166_1") != "IT":
                continue
            for rel in country.get("release_dates") or []:
                when = _parse(rel.get("release_date"))
                if rel.get("type") == 4 and when and start <= when <= end and (not best or when < best[0]):
                    best = (when, (rel.get("note") or "").strip())
        if not best:
            return None
        platform = it_flatrate(data)
        note = _clean_platform(best[1])
        if not platform and note and len(note) < 30:
            platform = note
        if not platform:
            companies = " ".join(_norm(c.get("name")) for c in data.get("production_companies") or [])
            for key, name in COMPANY_PLATFORM:
                if _norm(key) in companies:
                    platform = name
                    break
        return {"date": best[0].isoformat(), "platform": platform or "", "what": "film"}

    async def decorate(coming: dict) -> dict:
        if coming and coming.get("platform"):
            logo = (await provider_logos()).get(_norm(coming["platform"]))
            if logo:
                coming["platform_logo"] = logo
        return coming

    async def build() -> list:
        start, end = today() - timedelta(days=3), today() + timedelta(days=WINDOW_DAYS)
        span = {"gte": start.isoformat(), "lte": end.isoformat()}
        calls = []
        for page in (1, 2):
            calls.append(("tv", tmdb("/discover/tv", {
                "with_networks": "|".join(str(n) for n in NETWORKS), "first_air_date.gte": span["gte"],
                "first_air_date.lte": span["lte"], "sort_by": "popularity.desc", "page": page})))
            calls.append(("tv", tmdb("/discover/tv", {
                "with_watch_providers": "|".join(str(p) for p in IT_PROVIDERS), "watch_region": "IT",
                "air_date.gte": span["gte"], "air_date.lte": span["lte"], "sort_by": "popularity.desc", "page": page})))
            calls.append(("tv", tmdb("/discover/tv", {
                "with_networks": "|".join(str(n) for n in NETWORKS), "air_date.gte": span["gte"],
                "air_date.lte": span["lte"], "sort_by": "popularity.desc", "page": page})))
            calls.append(("movie", tmdb("/discover/movie", {
                "region": "IT", "with_release_type": "4", "release_date.gte": span["gte"],
                "release_date.lte": span["lte"], "sort_by": "popularity.desc", "page": page})))
        pages = await asyncio.gather(*(c[1] for c in calls))
        seen, candidates = set(), []
        for (kind, _), data in zip(calls, pages):
            for raw in data.get("results") or []:
                key = (kind, raw.get("id"))
                if not raw.get("id") or key in seen or not raw.get("poster_path") or not raw.get("backdrop_path"):
                    continue
                if not _has_latin(raw.get("title") or raw.get("name")) or raw.get("adult"):
                    continue
                seen.add(key)
                candidates.append((kind, raw))
        candidates.sort(key=lambda c: c[1].get("popularity") or 0, reverse=True)
        candidates = candidates[:90]

        sem = asyncio.Semaphore(8)

        async def check(kind, raw):
            async with sem:
                if kind == "tv":
                    data = await tmdb(f"/tv/{raw['id']}", {"append_to_response": "watch/providers"})
                    coming = await tv_coming(raw["id"], data)
                else:
                    data = await tmdb(f"/movie/{raw['id']}", {"append_to_response": "release_dates,watch/providers"})
                    coming = await movie_coming(raw["id"], data)
                if not coming or not coming.get("platform") or not worth_it(data or raw, coming):
                    return None
                # Solo le piattaforme che pubblicano a un orario preciso e noto.
                if coming["platform"] not in RELEASE_TIMES:
                    return None
                item = base_item(kind, data or raw)
                if not item.get("poster_path") or not item.get("backdrop_path"):
                    return None
                item["coming"] = await decorate(coming)
                return item

        found = [i for i in await asyncio.gather(*(check(k, r) for k, r in candidates)) if i]
        # Le più attese prima, poi in ordine di data.
        found.sort(key=lambda i: i.get("popularity") or 0, reverse=True)
        found = found[:MAX_ITEMS]
        found.sort(key=lambda i: (i["coming"]["date"], -(i.get("popularity") or 0)))
        return found

    def key_of(item) -> str:
        return f"{item.get('type')}:{item.get('tmdbId')}"

    def released_doc() -> dict:
        return col.find_one({"_id": "released"}) or {}

    def upcoming_only(rows) -> list:
        """Restano tutti i titoli non ancora pubblicati davvero, anche se l'orario è passato:
        escono solo quando la piattaforma li ha aggiunti (vedi confirm_releases)."""
        done = set((released_doc().get("keys") or []))
        out = []
        for item in rows or []:
            if key_of(item) in done:
                continue
            coming = with_time(item.get("coming") or {})
            coming["out"] = is_released(coming)
            out.append({**item, "coming": coming})
        return out

    def platform_offered(groups: dict, platform: str) -> bool:
        wanted = _norm(platform)
        for group in ("flatrate", "free", "ads"):
            for row in (groups or {}).get(group) or []:
                if _norm(_clean_platform(row.get("name"))) == wanted:
                    return True
        return False

    async def confirmed(item: dict) -> bool:
        coming = item.get("coming") or {}
        if coming.get("what") == "stagione":
            return True  # la serie è già sulla piattaforma: la nuova stagione compare all'orario di uscita
        try:
            import justwatch_offers
            year = int(str(item.get("release_date") or "")[:4] or 0) or None
            groups = await justwatch_offers.offers_for(item["type"], int(item["tmdbId"]),
                                                       [item.get("title"), item.get("original_title")], year, fresh=True)
            if groups and platform_offered(groups, coming.get("platform")):
                return True
        except Exception as exc:
            log.info("coming confirm justwatch: %s", exc)
        data = await tmdb(f"/{item['type']}/{item['tmdbId']}", {"append_to_response": "watch/providers"})
        italy = ((data.get("watch/providers") or {}).get("results") or {}).get("IT") or {}
        names = {_norm(_clean_platform(p.get("provider_name"))) for k in ("flatrate", "free", "ads") for p in italy.get(k) or []}
        return _norm(coming.get("platform")) in names

    async def confirm_releases() -> int:
        """Controlla online i titoli con l'orario di uscita passato: se la piattaforma li ha
        aggiunti, passano da «In arrivo!» ad «Aggiunti di recente»."""
        doc = col.find_one({"_id": "list-v2"}) or {}
        rel = released_doc()
        done = list(rel.get("keys") or [])
        recent = list(rel.get("items") or [])
        now = datetime.now(timezone.utc)
        moved = 0
        for item in doc.get("items") or []:
            key = key_of(item)
            coming = item.get("coming") or {}
            if key in done or not is_released(coming, now):
                continue
            moment = release_moment(coming) or now
            stale = now - moment.astimezone(timezone.utc) > timedelta(days=3)
            if stale or await confirmed(item):
                done.append(key)
                if not stale:
                    entry = {**{k: v for k, v in item.items() if k != "coming"},
                             "added_at": now.isoformat(), "platform": coming.get("platform")}
                    recent.insert(0, entry)
                    moved += 1
                    hook = getattr(core, "on_title_released", None)
                    if hook:
                        try:
                            await hook(entry)
                        except Exception as exc:
                            log.info("avvisi uscita: %s", exc)
        cutoff = (now - timedelta(days=7)).isoformat()
        recent = [r for r in recent if (r.get("added_at") or "") >= cutoff][:30]
        col.update_one({"_id": "released"}, {"$set": {"keys": done[-500:], "items": recent}}, upsert=True)
        return moved

    async def items(force: bool = False) -> list:
        doc = col.find_one({"_id": "list-v2"}) or {}
        at = doc.get("at")
        if isinstance(at, datetime) and at.tzinfo is None:
            at = at.replace(tzinfo=timezone.utc)
        fresh = isinstance(at, datetime) and datetime.now(timezone.utc) - at < REFRESH
        if doc.get("items") is not None and fresh and not force:
            return upcoming_only(doc["items"])
        if state["building"] is None:
            async def run():
                try:
                    found = await build()
                    col.update_one({"_id": "list-v2"}, {"$set": {"items": found, "at": datetime.now(timezone.utc)}}, upsert=True)
                    return found
                finally:
                    state["building"] = None
            state["building"] = asyncio.ensure_future(run())
        task = state["building"]
        if doc.get("items") is not None and not force:
            return upcoming_only(doc["items"])
        try:
            return upcoming_only(await asyncio.wait_for(asyncio.shield(task), timeout=60))
        except Exception as exc:
            log.warning("coming streaming: %s", exc)
            return upcoming_only(doc.get("items") or [])

    def coming_keys() -> set:
        """Titoli della fila «In arrivo!» non ancora usciti: restano apribili e cercabili."""
        doc = col.find_one({"_id": "list-v2"}) or {}
        done = set(released_doc().get("keys") or [])
        return {key_of(i) for i in doc.get("items") or []} - done

    core.coming_keys = coming_keys

    @app.get("/api/public/coming-streaming")
    async def public_coming_streaming():
        return {"items": await items()}

    @app.get("/api/public/coming-streaming/released")
    async def public_coming_released():
        """Titoli usciti da poco e confermati sulla piattaforma (per «Aggiunti di recente»)."""
        return {"items": released_doc().get("items") or []}

    @app.get("/api/public/coming-streaming/{media_type}/{tmdb_id}")
    async def public_coming_one(media_type: str, tmdb_id: int):
        kind = "tv" if media_type == "tv" else "movie"
        for item in await items():
            if item.get("type") == kind and int(item.get("tmdbId") or 0) == tmdb_id:
                return {"coming": item.get("coming")}
        if f"{kind}:{tmdb_id}" in set(released_doc().get("keys") or []):
            return {"coming": None}
        key = (kind, tmdb_id)
        hit = detail_cache.get(key)
        if hit and datetime.now(timezone.utc) - hit[0] < REFRESH:
            return {"coming": with_time(hit[1]) if hit[1] and not is_released(hit[1]) else None}
        coming = await (tv_coming(tmdb_id, back=0) if kind == "tv" else movie_coming(tmdb_id, back=0))
        if coming and not coming.get("platform"):
            coming = None
        coming = await decorate(coming) if coming else None
        detail_cache[key] = (datetime.now(timezone.utc), coming)
        if len(detail_cache) > 2000:
            detail_cache.clear()
        if not coming or is_released(coming):
            return {"coming": None}
        return {"coming": with_time(coming)}

    async def loop():
        await asyncio.sleep(45)
        last_build = None
        while True:
            try:
                if not last_build or datetime.now(timezone.utc) - last_build >= REFRESH:
                    await items(force=True)
                    last_build = datetime.now(timezone.utc)
                await confirm_releases()
            except Exception as exc:
                log.warning("coming streaming loop: %s", exc)
            await asyncio.sleep(10 * 60)

    return loop
