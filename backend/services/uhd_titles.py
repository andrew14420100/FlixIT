"""
Etichetta «4K» sulle copertine: solo i titoli che in Italia hanno davvero un'offerta in 4K
su una piattaforma ufficiale (abbonamento, noleggio o acquisto), secondo JustWatch.
L'elenco si aggiorna una volta al giorno e si salva nel database.
"""
import asyncio
import logging
from datetime import datetime, timedelta, timezone

log = logging.getLogger("uhd_titles")
REFRESH = timedelta(hours=24)


def install_uhd_titles(app, core):
    col = core.db["uhd_titles"]
    state = {"keys": None, "at": None, "error": ""}

    def load():
        if state["keys"] is None:
            doc = col.find_one({"_id": "it"}) or {}
            state["keys"] = set(doc.get("keys") or [])
            state["at"] = doc.get("at")
        return state["keys"]

    async def refresh():
        import justwatch_offers
        keys = await justwatch_offers.uhd_titles_in_italy()
        if len(keys) >= 50:
            now = datetime.now(timezone.utc)
            col.update_one({"_id": "it"}, {"$set": {"keys": keys, "at": now}}, upsert=True)
            state["keys"], state["at"], state["error"] = set(keys), now, ""
        return len(keys)

    def has_uhd(media_type, tmdb_id) -> bool:
        return f"{'tv' if media_type == 'tv' else 'movie'}:{int(tmdb_id)}" in load()

    core.has_uhd = has_uhd

    @app.get("/api/public/uhd-titles")
    async def public_uhd_titles():
        keys = load()
        return {"count": len(keys), "keys": sorted(keys), "error": state["error"],
                "updated_at": state["at"].isoformat() if isinstance(state["at"], datetime) else None}

    async def loop():
        await asyncio.sleep(60)
        while True:
            try:
                at = load() and state["at"]
                if isinstance(at, datetime) and at.tzinfo is None:
                    at = at.replace(tzinfo=timezone.utc)
                if not isinstance(at, datetime) or datetime.now(timezone.utc) - at >= REFRESH:
                    await refresh()
            except Exception as exc:
                state["error"] = str(exc)[:200]
                log.warning("uhd titles: %s", exc)
            await asyncio.sleep(60 * 60)

    return loop
