"""
Canale Telegram automatico di doveguardarlo.

Ogni 30 minuti cerca i titoli appena arrivati sul sito (gli stessi della fila
«Aggiunti di recente»: usciti e disponibili su una piattaforma italiana) e li
pubblica sul canale con locandina, piattaforme e pulsante per il sito.

Il token del bot NON sta nel codice né nel database: si legge solo dalla
variabile d'ambiente TELEGRAM_BOT_TOKEN (impostata su Render).
"""
import asyncio
import html
import logging
import os
from datetime import datetime, timezone

import httpx
from fastapi import Body, Depends, HTTPException

log = logging.getLogger("telegram_feed")

SITE = os.environ.get("PUBLIC_SITE_URL", "https://doveguardarlo.eu").rstrip("/")
INTERVAL_SECONDS = 30 * 60
DEFAULTS = {"_id": "telegram", "enabled": False, "channel": "", "chat_link": "", "max_per_run": 4}

GENRES = {
    28: "Azione", 12: "Avventura", 16: "Animazione", 35: "Commedia", 80: "Crime", 99: "Documentario",
    18: "Dramma", 10751: "Famiglia", 14: "Fantasy", 36: "Storia", 27: "Horror", 10402: "Musica",
    9648: "Mistero", 10749: "Romance", 878: "Fantascienza", 53: "Thriller", 10752: "Guerra", 37: "Western",
    10759: "Action & Adventure", 10765: "Sci-Fi & Fantasy", 10768: "War & Politics", 10764: "Reality",
}
OFFER_LABEL = {"flatrate": "abbonamento", "free": "gratis", "ads": "gratis con pubblicità", "rent": "noleggio", "buy": "acquisto"}


def _token() -> str:
    return (os.environ.get("TELEGRAM_BOT_TOKEN") or "").strip()


def install_telegram_feed(app, core):
    settings_col = core.db["telegram_settings"]
    posts_col = core.db["telegram_posts"]
    state = {"last_run": None, "last_result": None, "running": False}

    def settings() -> dict:
        doc = settings_col.find_one({"_id": "telegram"}) or {}
        return {**DEFAULTS, **doc}

    async def tg(method: str, payload: dict) -> dict:
        token = _token()
        if not token:
            raise RuntimeError("Manca TELEGRAM_BOT_TOKEN su Render")
        async with httpx.AsyncClient(timeout=20) as client:
            res = await client.post(f"https://api.telegram.org/bot{token}/{method}", json=payload)
        data = res.json() if res.headers.get("content-type", "").startswith("application/json") else {}
        if not data.get("ok"):
            raise RuntimeError(data.get("description") or f"Telegram ha risposto {res.status_code}")
        return data.get("result") or {}

    async def candidates() -> list:
        """Titoli appena arrivati sul sito, già filtrati come la home."""
        movies, shows = await asyncio.gather(
            core.fetch_tmdb_pages("/movie/now_playing", {"page": 1}),
            core.fetch_tmdb_pages("/tv/on_the_air", {"page": 1}),
        )
        items, seen = [], set()
        for data, kind in ((movies, "movie"), (shows, "tv")):
            for item in (data or {}).get("results") or []:
                key = f"{kind}:{item.get('id')}"
                if not item.get("id") or key in seen or not item.get("poster_path"):
                    continue
                seen.add(key)
                items.append({
                    "tmdbId": item["id"], "id": item["id"], "type": kind, "media_type": kind,
                    "title": item.get("title") or item.get("name"),
                    "overview": item.get("overview") or "",
                    "poster_path": item.get("poster_path"), "backdrop_path": item.get("backdrop_path"),
                    "release_date": item.get("release_date") or item.get("first_air_date") or "",
                    "vote_average": item.get("vote_average") or 0,
                    "genre_ids": item.get("genre_ids") or [],
                    "popularity": item.get("popularity") or 0,
                })
        items = await core.filter_available(items, limit=len(items) or 1)
        items.sort(key=lambda i: i.get("popularity") or 0, reverse=True)
        return items

    async def providers(kind: str, tmdb_id: int) -> list:
        data = await core.fetch_tmdb_data(f"/{kind}/{tmdb_id}/watch/providers", {}) or {}
        italy = (data.get("results") or {}).get("IT") or {}
        out, seen = [], set()
        for offer in ("flatrate", "free", "ads", "rent", "buy"):
            for prov in italy.get(offer) or []:
                name = prov.get("provider_name")
                if name and name not in seen:
                    seen.add(name)
                    out.append((name, OFFER_LABEL[offer]))
        return out[:6]

    def caption(item: dict, provs: list) -> str:
        kind = "Serie TV" if item["type"] == "tv" else "Film"
        year = (item.get("release_date") or "")[:4]
        genres = [GENRES[g] for g in item.get("genre_ids") or [] if g in GENRES][:3]
        lines = [f"🎬 <b>{html.escape(item['title'] or '')}</b>" + (f" ({year})" if year else "")]
        lines.append(" · ".join([kind] + genres))
        vote = float(item.get("vote_average") or 0)
        if vote >= 1:
            lines.append(f"⭐ {vote:.1f}".replace(".", ","))
        overview = (item.get("overview") or "").strip()
        if overview:
            if len(overview) > 320:
                overview = overview[:317].rsplit(" ", 1)[0] + "…"
            lines.append("")
            lines.append(html.escape(overview))
        if provs:
            lines.append("")
            grouped = {}
            for name, label in provs:
                grouped.setdefault(label, []).append(name)
            lines.append("📺 <b>Dove guardarlo:</b> " + " · ".join(
                f"{', '.join(html.escape(n) for n in names)} ({label})" for label, names in grouped.items()
            ))
        tags = ["#Film" if item["type"] == "movie" else "#SerieTV"] + [
            "#" + "".join(ch for ch in g.title() if ch.isalnum()) for g in genres
        ]
        lines.append("")
        lines.append(" ".join(tags))
        return "\n".join(lines)[:1020]

    async def publish(item: dict, channel: str) -> dict:
        provs = await providers(item["type"], item["tmdbId"])
        link = f"{SITE}/browse/{item['type']}/{item['tmdbId']}"
        photo = f"https://image.tmdb.org/t/p/w780{item['poster_path']}"
        result = await tg("sendPhoto", {
            "chat_id": channel,
            "photo": photo,
            "caption": caption(item, provs),
            "parse_mode": "HTML",
            "reply_markup": {"inline_keyboard": [[{"text": "📍 Dove guardarlo", "url": link}]]},
        })
        return {"message_id": result.get("message_id"), "link": link}

    async def run_once(force_send: bool = False) -> dict:
        if state["running"]:
            return {"ok": False, "error": "Pubblicazione già in corso"}
        state["running"] = True
        try:
            cfg = settings()
            if not _token():
                return {"ok": False, "error": "Manca TELEGRAM_BOT_TOKEN su Render"}
            if not cfg.get("channel"):
                return {"ok": False, "error": "Imposta il canale (es. @doveguardarlo)"}
            items = await candidates()
            first_time = posts_col.count_documents({}) == 0
            def eligible(i):
                doc = posts_col.find_one({"_id": f"{i['type']}:{i['tmdbId']}"})
                # «Pubblica anche i titoli attuali» include quelli solo segnati alla prima attivazione.
                return doc is None or (force_send and doc.get("baseline"))
            new_items = [i for i in items if eligible(i)]
            now = datetime.now(timezone.utc).isoformat()
            if first_time and not force_send:
                # Prima attivazione: si segnano i titoli già presenti senza inondare il canale.
                for i in new_items:
                    posts_col.update_one({"_id": f"{i['type']}:{i['tmdbId']}"},
                                         {"$set": {"title": i["title"], "baseline": True, "at": now}}, upsert=True)
                return {"ok": True, "baseline": len(new_items), "sent": 0}
            sent, errors = [], []
            for item in new_items[: max(1, int(cfg.get("max_per_run") or 4))]:
                try:
                    info = await publish(item, cfg["channel"])
                    posts_col.update_one({"_id": f"{item['type']}:{item['tmdbId']}"},
                                         {"$set": {"title": item["title"], "at": now, **info},
                                          "$unset": {"baseline": ""}}, upsert=True)
                    sent.append(item["title"])
                    await asyncio.sleep(3)
                except Exception as exc:  # un titolo andato male non ferma gli altri
                    errors.append(f"{item['title']}: {exc}")
            return {"ok": not errors, "sent": len(sent), "titles": sent, "errors": errors,
                    "waiting": max(0, len(new_items) - len(sent) - len(errors))}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}
        finally:
            state["running"] = False
            state["last_run"] = datetime.now(timezone.utc).isoformat()

    async def loop():
        await asyncio.sleep(90)
        while True:
            try:
                if settings().get("enabled") and _token():
                    state["last_result"] = await run_once()
            except Exception as exc:
                log.warning("telegram feed: %s", exc)
            await asyncio.sleep(INTERVAL_SECONDS)

    # ---------------- admin ----------------
    @app.get("/api/admin/telegram/status")
    async def telegram_status(admin=Depends(core.get_current_admin)):
        cfg = settings()
        bot = None
        if _token():
            try:
                me = await tg("getMe", {})
                bot = {"username": me.get("username"), "name": me.get("first_name")}
            except Exception as exc:
                bot = {"error": str(exc)}
        recent = list(posts_col.find({"baseline": {"$ne": True}}, {"title": 1, "at": 1, "link": 1}).sort("at", -1).limit(10))
        for row in recent:
            row["key"] = row.pop("_id")
        return {
            "token_set": bool(_token()), "bot": bot,
            "enabled": bool(cfg.get("enabled")), "channel": cfg.get("channel") or "",
            "chat_link": cfg.get("chat_link") or "", "max_per_run": cfg.get("max_per_run") or 4,
            "interval_minutes": INTERVAL_SECONDS // 60,
            "posted": posts_col.count_documents({"baseline": {"$ne": True}}),
            "last_run": state["last_run"], "last_result": state["last_result"], "recent": recent,
        }

    @app.put("/api/admin/telegram/settings")
    async def telegram_settings(data: dict = Body(...), admin=Depends(core.get_current_admin)):
        update = {}
        if "enabled" in data:
            update["enabled"] = bool(data["enabled"])
        if "channel" in data:
            channel = str(data["channel"] or "").strip()
            if channel and not (channel.startswith("@") or channel.lstrip("-").isdigit()):
                channel = "@" + channel.split("/")[-1]
            update["channel"] = channel
        if "chat_link" in data:
            update["chat_link"] = str(data["chat_link"] or "").strip()
        if "max_per_run" in data:
            update["max_per_run"] = min(10, max(1, int(data["max_per_run"] or 4)))
        settings_col.update_one({"_id": "telegram"}, {"$set": update}, upsert=True)
        return {"ok": True, **{k: v for k, v in settings().items() if k != "_id"}}

    @app.post("/api/admin/telegram/test")
    async def telegram_test(admin=Depends(core.get_current_admin)):
        cfg = settings()
        if not cfg.get("channel"):
            raise HTTPException(400, "Imposta prima il canale")
        try:
            chat = f"\n💬 Per chiacchierare: {html.escape(cfg['chat_link'])}" if cfg.get("chat_link") else ""
            await tg("sendMessage", {
                "chat_id": cfg["channel"], "parse_mode": "HTML", "disable_web_page_preview": True,
                "text": "👋 <b>Benvenuti nel canale di doveguardarlo!</b>\n"
                        "Qui arrivano in automatico i nuovi film e serie disponibili sulle piattaforme italiane, "
                        f"con dove guardarli.\n🌐 {SITE}{chat}",
            })
        except Exception as exc:
            raise HTTPException(400, str(exc))
        return {"ok": True}

    @app.post("/api/admin/telegram/run")
    async def telegram_run(data: dict = Body(default={}), admin=Depends(core.get_current_admin)):
        result = await run_once(force_send=bool((data or {}).get("send_current")))
        state["last_result"] = result
        return result

    return loop
