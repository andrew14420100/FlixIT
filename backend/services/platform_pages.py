"""
Pagine per piattaforma (/piattaforma/netflix ...): ultime uscite, i più visti ora, in arrivo e
i più votati su quella piattaforma in Italia. Dati TMDB (watch providers per l'Italia).
"""
import asyncio
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException

PLATFORM_PAGES = [
    ("netflix", 8, "Netflix"), ("prime-video", 119, "Prime Video"), ("disney-plus", 337, "Disney+"),
    ("apple-tv", 350, "Apple TV"), ("hbo-max", 1899, "HBO Max"), ("now", 39, "NOW"), ("sky-go", 29, "Sky Go"),
    ("paramount-plus", 531, "Paramount+"), ("raiplay", 222, "RaiPlay"), ("mediaset-infinity", 359, "Mediaset Infinity"),
    ("timvision", 109, "TIMVISION"), ("discovery-plus", 524, "Discovery+"), ("mubi", 11, "MUBI"),
    ("crunchyroll", 283, "Crunchyroll"), ("pluto-tv", 300, "Pluto TV"),
]
BY_SLUG = {slug: (pid, name) for slug, pid, name in PLATFORM_PAGES}


def install_platform_pages(app, core):
    cache: dict = {}

    async def tmdb(endpoint, params=None):
        try:
            return await core.fetch_tmdb_data(endpoint, dict(params or {})) or {}
        except Exception:
            return {}

    def item(raw: dict, kind: str) -> dict:
        title = raw.get("title") or raw.get("name") or ""
        return {
            "id": raw.get("id"), "tmdbId": raw.get("id"), "type": kind, "media_type": kind, "title": title, "name": title,
            "overview": raw.get("overview") or "", "poster_path": raw.get("poster_path"), "backdrop_path": raw.get("backdrop_path"),
            "release_date": raw.get("release_date") or raw.get("first_air_date") or "", "vote_average": raw.get("vote_average") or 0,
            "genre_ids": raw.get("genre_ids") or [], "popularity": raw.get("popularity") or 0,
        }

    async def discover(pid: int, sort: str, extra: dict | None = None, pages: int = 1) -> list:
        today = datetime.now(timezone.utc).date().isoformat()
        out = []
        for kind in ("movie", "tv"):
            date_field = "primary_release_date" if kind == "movie" else "first_air_date"
            params = {"with_watch_providers": pid, "watch_region": "IT", "with_watch_monetization_types": "flatrate|free|ads",
                      "sort_by": sort.replace("DATE", date_field), f"{date_field}.lte": today, **(extra or {})}
            if "DATE" in sort:
                params["vote_count.gte"] = 3
            results = await asyncio.gather(*(tmdb(f"/discover/{kind}", {**params, "page": p}) for p in range(1, pages + 1)))
            for data in results:
                out += [item(r, kind) for r in data.get("results") or [] if r.get("poster_path")]
        return out

    @app.get("/api/public/platforms/pages")
    async def platform_index():
        return {"items": [{"slug": s, "id": pid, "name": n} for s, pid, n in PLATFORM_PAGES]}

    @app.get("/api/public/platform/{slug}")
    async def platform_page(slug: str):
        if slug not in BY_SLUG:
            raise HTTPException(404, "Piattaforma non trovata")
        hit = cache.get(slug)
        if hit and datetime.now(timezone.utc) - hit[0] < timedelta(hours=3):
            return hit[1]
        pid, name = BY_SLUG[slug]
        since = (datetime.now(timezone.utc).date() - timedelta(days=120)).isoformat()
        latest, popular, best = await asyncio.gather(
            discover(pid, "DATE.desc", {"vote_count.gte": 3}),
            discover(pid, "popularity.desc", pages=1),
            discover(pid, "vote_average.desc", {"vote_count.gte": 800}),
        )
        latest.sort(key=lambda i: i["release_date"], reverse=True)
        popular.sort(key=lambda i: i["popularity"], reverse=True)
        best.sort(key=lambda i: i["vote_average"], reverse=True)
        coming = []
        try:
            from_list = core.db["coming_streaming"].find_one({"_id": "list-v2"}) or {}
            coming = [i for i in from_list.get("items") or [] if (i.get("coming") or {}).get("platform") == name]
        except Exception:
            coming = []
        logos = await tmdb("/watch/providers/movie", {"watch_region": "IT"})
        logo = next((p.get("logo_path") for p in logos.get("results") or [] if p.get("provider_id") == pid), None)

        def dedupe(rows, limit=24):
            seen, out = set(), []
            for r in rows:
                key = (r["type"], r["id"])
                if key in seen:
                    continue
                seen.add(key)
                out.append(r)
            return out[:limit]

        payload = {
            "slug": slug, "id": pid, "name": name, "logo": logo,
            "sections": [s for s in [
                {"key": "latest", "title": f"Ultime uscite su {name}", "items": dedupe([i for i in latest if i["release_date"] >= since] or latest)},
                {"key": "coming", "title": f"In arrivo su {name}", "items": coming},
                {"key": "popular", "title": f"I più visti ora su {name}", "items": dedupe(popular)},
                {"key": "best", "title": f"I più votati su {name}", "items": dedupe(best)},
            ] if s["items"]],
        }
        cache[slug] = (datetime.now(timezone.utc), payload)
        return payload
