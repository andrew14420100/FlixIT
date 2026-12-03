"""
Top 10 di oggi in Italia: una sola classifica che unisce più fonti.

- JustWatch: titoli più cercati e cliccati in Italia nelle ultime 24 ore (peso maggiore,
  perché è il dato più vicino a cosa guardano gli italiani sulle piattaforme);
- TMDB: tendenze di oggi e della settimana nel mondo;
- voto medio di TMDB come spareggio.
Restano solo i titoli disponibili su una piattaforma ufficiale in Italia.
"""
import asyncio
import logging
from datetime import datetime, timedelta, timezone

log = logging.getLogger("top10_italia")
REFRESH = timedelta(hours=1)


def install_top10_italia(app, core):
    state = {"at": None, "items": [], "sources": []}
    history = core.db["top10_history"]

    def rome_day(offset: int = 0) -> str:
        try:
            from zoneinfo import ZoneInfo
            now = datetime.now(ZoneInfo("Europe/Rome"))
        except Exception:
            now = datetime.now(timezone.utc) + timedelta(hours=1)
        return (now.date() + timedelta(days=offset)).isoformat()

    def add_trend(items: list) -> list:
        """Freccia rispetto a ieri: posizione di ieri salvata nella cronologia della Top 10."""
        today, yesterday = rome_day(), rome_day(-1)
        ranks = {f"{i['type']}:{i['tmdbId']}": i["rank"] for i in items}
        history.update_one({"_id": today}, {"$set": {"ranks": ranks, "at": datetime.now(timezone.utc)}}, upsert=True)
        before = (history.find_one({"_id": yesterday}) or {}).get("ranks") or {}
        for item in items:
            old = before.get(f"{item['type']}:{item['tmdbId']}")
            if not before:
                item["trend"] = None
            elif old is None:
                item["trend"] = {"dir": "new"}
            elif old > item["rank"]:
                item["trend"] = {"dir": "up", "by": old - item["rank"]}
            elif old < item["rank"]:
                item["trend"] = {"dir": "down", "by": item["rank"] - old}
            else:
                item["trend"] = {"dir": "same"}
        return items
    lock = asyncio.Lock()

    async def tmdb(endpoint, params=None):
        try:
            return await core.fetch_tmdb_data(endpoint, dict(params or {})) or {}
        except Exception:
            return {}

    async def build() -> list:
        scores: dict = {}
        sources = []

        def add(kind, tmdb_id, rank, total, weight):
            key = (kind, int(tmdb_id))
            scores[key] = scores.get(key, 0.0) + weight * (total - rank) / total

        try:
            import justwatch_offers
            popular = await justwatch_offers.popular_in_italy(40)
            for rank, (kind, tmdb_id, _title) in enumerate(popular):
                add(kind, tmdb_id, rank, len(popular), 3.0)
            if popular:
                sources.append("JustWatch Italia")
        except Exception as exc:
            log.info("top10 justwatch: %s", exc)

        day, week = await asyncio.gather(tmdb("/trending/all/day"), tmdb("/trending/all/week"))
        for data, weight, label in ((day, 2.0, "TMDB oggi"), (week, 1.0, "TMDB settimana")):
            rows = [r for r in data.get("results") or [] if r.get("media_type") in ("movie", "tv")]
            for rank, row in enumerate(rows):
                add(row["media_type"], row["id"], rank, len(rows), weight)
            if rows:
                sources.append(label)

        ranked = sorted(scores.items(), key=lambda kv: kv[1], reverse=True)[:40]
        details = await asyncio.gather(*(tmdb(f"/{k[0]}/{k[1]}") for k, _ in ranked))
        items = []
        for (key, score), data in zip(ranked, details):
            if not data.get("id") or not data.get("poster_path"):
                continue
            items.append({
                "id": data["id"], "tmdbId": data["id"], "type": key[0], "media_type": key[0],
                "title": data.get("title") or data.get("name") or "",
                "overview": data.get("overview") or "",
                "poster_path": data.get("poster_path"), "backdrop_path": data.get("backdrop_path"),
                "release_date": data.get("release_date") or data.get("first_air_date") or "",
                "vote_average": data.get("vote_average") or 0,
                "genre_ids": [g.get("id") for g in data.get("genres") or []],
                "popularity": data.get("popularity") or 0,
                "top10_score": round(score + (data.get("vote_average") or 0) / 100, 4),
            })
        items.sort(key=lambda i: i["top10_score"], reverse=True)
        try:
            items = await core.filter_available(items, limit=10)
        except Exception:
            items = items[:10]
        for rank, item in enumerate(items, 1):
            item["rank"] = rank
        state["sources"] = sources
        return items[:10]

    async def current() -> list:
        if state["at"] and datetime.now(timezone.utc) - state["at"] < REFRESH and state["items"]:
            return state["items"]
        async with lock:
            if state["at"] and datetime.now(timezone.utc) - state["at"] < REFRESH and state["items"]:
                return state["items"]
            try:
                found = await build()
                if len(found) >= 5:
                    state["items"], state["at"] = add_trend(found), datetime.now(timezone.utc)
            except Exception as exc:
                log.warning("top10: %s", exc)
        return state["items"]

    @app.get("/api/public/top10-italia")
    async def public_top10_italia():
        return {"items": await current(), "sources": state["sources"]}
