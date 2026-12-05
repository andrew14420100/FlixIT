"""
SEO: dati per titolo, anteprime social e sitemap.
- /api/public/seo/{tipo}/{id}: titolo, descrizione, immagine, piattaforme e dati strutturati (schema.org)
  usati dalla funzione Cloudflare che riscrive l'HTML di ogni pagina (Google, WhatsApp, Telegram...).
- /api/public/sitemap.xml: home, catalogo, piattaforme e i titoli disponibili in Italia.
"""
import html
import json
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from fastapi.responses import Response

SITE = "https://doveguardarlo.eu"
IMG = "https://image.tmdb.org/t/p/"


def install_seo(app, core):
    cache: dict = {}
    sitemap_cache = {"at": None, "xml": ""}

    async def tmdb(endpoint, params=None):
        try:
            return await core.fetch_tmdb_data(endpoint, dict(params or {})) or {}
        except Exception:
            return {}

    def platforms_of(data: dict) -> list:
        italy = ((data.get("watch/providers") or {}).get("results") or {}).get("IT") or {}
        names = []
        try:
            from services.user_features import platform_name
        except Exception:
            platform_name = lambda n: n  # noqa: E731
        for group in ("flatrate", "free", "ads", "rent", "buy"):
            for prov in sorted(italy.get(group) or [], key=lambda p: p.get("display_priority") or 99):
                name = platform_name(prov.get("provider_name"))
                if name and name not in names:
                    names.append(name)
        return names

    def join_it(names: list) -> str:
        if not names:
            return ""
        if len(names) == 1:
            return names[0]
        return ", ".join(names[:-1]) + " e " + names[-1]

    @app.get("/api/public/seo/{media_type}/{tmdb_id}")
    async def seo_title(media_type: str, tmdb_id: int):
        kind = "tv" if media_type == "tv" else "movie"
        key = (kind, tmdb_id)
        hit = cache.get(key)
        if hit and datetime.now(timezone.utc) - hit[0] < timedelta(hours=12):
            return hit[1]
        data = await tmdb(f"/{kind}/{tmdb_id}", {"append_to_response": "watch/providers,credits"})
        if not data.get("id"):
            raise HTTPException(404, "Titolo non trovato")
        name = data.get("title") or data.get("name") or ""
        year = str(data.get("release_date") or data.get("first_air_date") or "")[:4]
        platforms = platforms_of(data)
        kind_it = "la serie" if kind == "tv" else "il film"
        where = (f"{name} è disponibile in Italia su {join_it(platforms[:4])}." if platforms
                 else f"Scopri dove guardare {kind_it} {name} in Italia.")
        overview = (data.get("overview") or "").strip()
        description = (where + " " + overview).strip()
        if len(description) > 300:
            description = description[:297].rsplit(" ", 1)[0] + "…"
        image = IMG + "w1280" + data["backdrop_path"] if data.get("backdrop_path") else (IMG + "w780" + data["poster_path"] if data.get("poster_path") else "")
        url = f"{SITE}/browse/{kind}/{tmdb_id}"
        genres = [g.get("name") for g in data.get("genres") or [] if g.get("name")]
        cast = [c.get("name") for c in ((data.get("credits") or {}).get("cast") or [])[:5] if c.get("name")]
        schema = {
            "@context": "https://schema.org", "@type": "TVSeries" if kind == "tv" else "Movie",
            "name": name, "url": url, "description": overview[:500] or where, "inLanguage": "it",
            "image": IMG + "w780" + data["poster_path"] if data.get("poster_path") else image,
            "genre": genres, "actor": [{"@type": "Person", "name": n} for n in cast],
        }
        if year:
            schema["datePublished"] = data.get("release_date") or data.get("first_air_date")
        if data.get("vote_count", 0) >= 10:
            schema["aggregateRating"] = {"@type": "AggregateRating", "ratingValue": round(float(data.get("vote_average") or 0), 1),
                                         "bestRating": 10, "worstRating": 0, "ratingCount": int(data.get("vote_count") or 0)}
        payload = {
            "title": f"Dove guardare {name}{f' ({year})' if year else ''} in streaming in Italia | doveguardarlo",
            "description": description, "image": image, "url": url, "name": name, "platforms": platforms,
            "type": "video.tv_show" if kind == "tv" else "video.movie", "schema": schema,
        }
        cache[key] = (datetime.now(timezone.utc), payload)
        if len(cache) > 5000:
            cache.clear()
        return payload

    @app.get("/api/public/seo-platform/{slug}")
    async def seo_platform(slug: str):
        from services.platform_pages import BY_SLUG
        if slug not in BY_SLUG:
            raise HTTPException(404)
        name = BY_SLUG[slug][1]
        return {
            "title": f"Novità su {name} in Italia: film e serie da vedere | doveguardarlo",
            "description": f"Cosa c'è di nuovo su {name}: ultime uscite, titoli in arrivo con data e orario, i più visti e i più votati in Italia.",
            "url": f"{SITE}/piattaforma/{slug}", "image": f"{SITE}/icon-512.png", "type": "website",
        }

    async def build_sitemap() -> str:
        from services.platform_pages import PLATFORM_PAGES
        urls = [(SITE + "/", "daily", "1.0"), (SITE + "/archivio", "daily", "0.8"), (SITE + "/piattaforme", "weekly", "0.7")]
        urls += [(f"{SITE}/piattaforma/{slug}", "daily", "0.7") for slug, _, _ in PLATFORM_PAGES]
        seen = set()
        titles = []

        def add(kind, tid):
            key = (kind, int(tid))
            if key not in seen:
                seen.add(key)
                titles.append(key)

        try:
            for doc in core.db["coming_streaming"].find_one({"_id": "list-v2"}, {"items.type": 1, "items.tmdbId": 1}).get("items") or []:
                add(doc["type"], doc["tmdbId"])
        except Exception:
            pass
        try:
            cursor = core.db["italian_index"].find({"ok": True}, {"type": 1, "tmdbId": 1}).limit(20000)
            for doc in cursor:
                add(doc.get("type") or "movie", doc.get("tmdbId"))
        except Exception:
            pass
        for kind in ("movie", "tv"):
            for page in range(1, 11):
                data = await tmdb(f"/discover/{kind}", {"watch_region": "IT", "with_watch_monetization_types": "flatrate|free|ads|rent|buy",
                                                         "sort_by": "popularity.desc", "page": page})
                for row in data.get("results") or []:
                    add(kind, row["id"])
        urls += [(f"{SITE}/browse/{k}/{i}", "weekly", "0.6") for k, i in titles[:45000]]
        today = datetime.now(timezone.utc).date().isoformat()
        body = "".join(
            f"<url><loc>{html.escape(u)}</loc><lastmod>{today}</lastmod><changefreq>{f}</changefreq><priority>{p}</priority></url>"
            for u, f, p in urls)
        return '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + body + "</urlset>"

    @app.get("/api/public/sitemap.xml")
    async def sitemap():
        if not sitemap_cache["at"] or datetime.now(timezone.utc) - sitemap_cache["at"] > timedelta(hours=6):
            sitemap_cache["xml"] = await build_sitemap()
            sitemap_cache["at"] = datetime.now(timezone.utc)
        return Response(content=sitemap_cache["xml"], media_type="application/xml",
                        headers={"Cache-Control": "public, max-age=21600"})
