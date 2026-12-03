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
import json
import logging
import os
from io import BytesIO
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
OFFER_LABEL = {
    "flatrate": "incluso nell'abbonamento",
    "free": "gratis",
    "ads": "gratis con pubblicità",
    "rent": "a noleggio",
    "buy": "da acquistare",
    "rentbuy": "a noleggio o da acquistare",
}
OFFER_ORDER = ("flatrate", "free", "ads", "rent", "buy")
CARD_LABEL = {
    "flatrate": "Incluso nell'abbonamento",
    "free": "Gratis",
    "ads": "Gratis con pubblicità",
    "rent": "A noleggio",
    "buy": "Da acquistare",
    "rentbuy": "Noleggio o acquisto",
}
# Icona accanto a ogni piattaforma (Telegram non permette immagini nel testo).
PLATFORM_ICON = [
    ("netflix", "🔴"), ("prime video", "🔵"), ("amazon", "🔵"), ("disney", "✨"), ("apple", "🍎"),
    ("now", "🟡"), ("sky", "🛰"), ("raiplay", "🔷"), ("rai ", "🔷"), ("mediaset", "🟣"), ("infinity", "🟣"),
    ("paramount", "⛰"), ("timvision", "🟦"), ("discovery", "🌍"), ("dazn", "🟨"), ("chili", "🌶"),
    ("google", "🟢"), ("youtube", "▶️"), ("rakuten", "🟥"), ("mubi", "🎞"), ("crunchyroll", "🟠"), ("pluto", "🪐"),
]


def _icon(name: str) -> str:
    low = (name or "").lower() + " "
    for key, icon in PLATFORM_ICON:
        if key in low:
            return icon
    return "📺"


def _duration(minutes) -> str:
    try:
        minutes = int(minutes or 0)
    except (TypeError, ValueError):
        return ""
    if minutes <= 0:
        return ""
    hours, mins = divmod(minutes, 60)
    return f"{hours} h {mins:02d} min" if hours else f"{mins} min"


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

    async def tg_upload(method: str, data: dict, photo: bytes) -> dict:
        token = _token()
        if not token:
            raise RuntimeError("Manca TELEGRAM_BOT_TOKEN su Render")
        async with httpx.AsyncClient(timeout=40) as client:
            res = await client.post(f"https://api.telegram.org/bot{token}/{method}", data=data,
                                    files={"photo": ("doveguardarlo.jpg", photo, "image/jpeg")})
        body = res.json() if res.headers.get("content-type", "").startswith("application/json") else {}
        if not body.get("ok"):
            raise RuntimeError(body.get("description") or f"Telegram ha risposto {res.status_code}")
        return body.get("result") or {}

    async def fetch_image(url: str):
        from PIL import Image
        async with httpx.AsyncClient(timeout=20, follow_redirects=True) as client:
            res = await client.get(url)
        res.raise_for_status()
        return Image.open(BytesIO(res.content))

    async def make_card(item: dict, info: dict):
        from services.telegram_card import render_card
        poster = await fetch_image(f"https://image.tmdb.org/t/p/w780{item['poster_path']}")
        rows = [(name, CARD_LABEL[offer]) for name, offer in (info.get("offers") or [])[:4]]
        logos = {}
        for name, _label in rows:
            path = (info.get("logo_paths") or {}).get(name)
            if path:
                try:
                    logos[name] = await fetch_image(f"https://image.tmdb.org/t/p/w154{path}")
                except Exception:
                    pass
        is_tv = item["type"] == "tv"
        facts = ["Serie TV" if is_tv else "Film"]
        year = (item.get("release_date") or "")[:4]
        if year:
            facts.append(year)
        if is_tv and info.get("seasons"):
            facts.append(f"{info['seasons']} {'stagione' if info['seasons'] == 1 else 'stagioni'}")
        elif not is_tv and _duration(info.get("runtime")):
            facts.append(_duration(info.get("runtime")))
        genres = info.get("genres") or []
        meta = " · ".join(facts) + (" · " + ", ".join(genres) if genres else "")
        recent = year.isdigit() and int(year) >= datetime.now(timezone.utc).year - 1
        return await asyncio.to_thread(render_card, poster, item["title"] or "", meta, rows, logos,
                                       float(item.get("vote_average") or 0),
                                       "NUOVO SU DOVEGUARDARLO" if recent else "ORA DISPONIBILE IN ITALIA")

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

    async def details(kind: str, tmdb_id: int) -> dict:
        data = await core.fetch_tmdb_data(f"/{kind}/{tmdb_id}", {
            "language": "it-IT",
            "append_to_response": "watch/providers,videos",
            "include_video_language": "it,en,null",
        }) or {}
        italy = ((data.get("watch/providers") or {}).get("results") or {}).get("IT") or {}
        offers, included, logo_paths = [], set(), {}
        def clean(name: str) -> str:
            # Varianti della stessa piattaforma (canali Amazon/Apple, piani con pubblicità): non servono.
            low = name.lower()
            if "amazon channel" in low or "apple tv channel" in low or "roku premium" in low:
                return ""
            for suffix in (" with ads", " basic with ads", " standard with ads"):
                if low.endswith(suffix):
                    return name[: -len(suffix)].strip()
            return name.replace("Apple TV Store", "Apple TV")
        for offer in OFFER_ORDER:
            for prov in italy.get(offer) or []:
                name = clean(prov.get("provider_name") or "")
                if not name or name in included:
                    continue
                if offer in ("flatrate", "free", "ads"):
                    included.add(name)
                existing = next((i for i, (n, _o) in enumerate(offers) if n == name), None)
                if existing is not None:
                    # Stessa piattaforma a noleggio e da acquistare: una riga sola.
                    if {offers[existing][1], offer} == {"rent", "buy"}:
                        offers[existing] = (name, "rentbuy")
                    continue
                offers.append((name, offer))
                if prov.get("logo_path"):
                    logo_paths.setdefault(name, prov["logo_path"])
        trailer = None
        for video in (data.get("videos") or {}).get("results") or []:
            if video.get("site") == "YouTube" and video.get("type") in ("Trailer", "Teaser"):
                trailer = f"https://www.youtube.com/watch?v={video.get('key')}"
                if video.get("iso_639_1") == "it":
                    break
        return {
            "offers": offers[:8],
            "logo_paths": logo_paths,
            "genres": [g.get("name") for g in data.get("genres") or [] if g.get("name")][:3],
            "runtime": data.get("runtime") or ((data.get("episode_run_time") or [None])[0]),
            "seasons": data.get("number_of_seasons"),
            "tagline": (data.get("tagline") or "").strip(),
            "trailer": trailer,
            "overview": (data.get("overview") or "").strip(),
        }

    def caption(item: dict, info: dict) -> str:
        is_tv = item["type"] == "tv"
        year = (item.get("release_date") or "")[:4]
        genres = info.get("genres") or [GENRES[g] for g in item.get("genre_ids") or [] if g in GENRES][:3]

        recent = year.isdigit() and int(year) >= datetime.now(timezone.utc).year - 1
        head = ["🆕 <b>Nuovo su doveguardarlo</b>" if recent else "✅ <b>Ora disponibile in Italia</b>", ""]
        head.append(f"{'📺' if is_tv else '🎬'} <b>{html.escape((item['title'] or '').upper())}</b>")
        facts = ["Serie TV" if is_tv else "Film"]
        if year:
            facts.append(year)
        if is_tv and info.get("seasons"):
            facts.append(f"{info['seasons']} {'stagione' if info['seasons'] == 1 else 'stagioni'}")
        elif not is_tv and _duration(info.get("runtime")):
            facts.append(_duration(info.get("runtime")))
        head.append("<i>" + " · ".join(facts) + "</i>")
        if genres:
            head.append("🎭 " + html.escape(", ".join(genres)))
        vote = float(item.get("vote_average") or 0)
        if vote >= 1:
            head.append(f"⭐ <b>{vote:.1f}</b>/10".replace(".", ","))
        if info.get("tagline"):
            head.append(f"💬 <i>«{html.escape(info['tagline'])}»</i>")

        tail = ["", "📍 <b>Dove guardarlo in Italia</b>"]
        offers = info.get("offers") or []
        if offers:
            for name, offer in offers:
                tail.append(f"  ➜ <b>{html.escape(name)}</b> — {OFFER_LABEL[offer]}")
        else:
            tail.append("  ➜ trovi le piattaforme aggiornate sul sito")
        tail += ["", "👇 <i>Tocca «Dove guardarlo» per prezzi, qualità e tutti i dettagli</i>"]
        tags = ["#SerieTV" if is_tv else "#Film"] + [
            "#" + "".join(ch for ch in g.title() if ch.isalnum()) for g in genres
        ]
        tail += ["", " ".join(tags)]

        overview = info.get("overview") or (item.get("overview") or "").strip()
        fixed = len("\n".join(head + tail)) + 60
        room = max(0, min(380, 1024 - fixed))  # limite di Telegram per le didascalie
        middle = []
        if overview and room > 80:
            if len(overview) > room:
                overview = overview[: room - 1].rsplit(" ", 1)[0] + "…"
            middle = ["", "📖 <b>Di cosa parla</b>", f"<blockquote expandable>{html.escape(overview)}</blockquote>"]
        return "\n".join(head + middle + tail)[:1024]

    async def publish(item: dict, channel: str) -> dict:
        info = await details(item["type"], item["tmdbId"])
        link = f"{SITE}/browse/{item['type']}/{item['tmdbId']}"
        photo = f"https://image.tmdb.org/t/p/w780{item['poster_path']}"
        buttons = [[{"text": "📍 Dove guardarlo", "url": link}]]
        second = []
        if info.get("trailer"):
            second.append({"text": "▶️ Trailer", "url": info["trailer"]})
        chat = settings().get("chat_link")
        if chat and chat.startswith("https://t.me/") and chat.rstrip("/") != "https://t.me/doveguardarlo":
            second.append({"text": "💬 Parliamone", "url": chat})
        if second:
            buttons.append(second)
        caption_text = caption(item, info)
        markup = {"inline_keyboard": buttons}
        card = None
        try:
            card = await make_card(item, info)
        except Exception as exc:  # se l'immagine non si genera, si usa la locandina
            log.warning("telegram card: %s", exc)
        if card:
            result = await tg_upload("sendPhoto", {
                "chat_id": channel, "caption": caption_text, "parse_mode": "HTML",
                "reply_markup": json.dumps(markup),
            }, card)
        else:
            result = await tg("sendPhoto", {
                "chat_id": channel, "photo": photo, "caption": caption_text,
                "parse_mode": "HTML", "reply_markup": markup,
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
        chat_link = (cfg.get("chat_link") or "").strip()
        has_chat = chat_link.startswith("https://t.me/") and chat_link.rstrip("/") != "https://t.me/doveguardarlo"
        lines = [
            "👋 <b>Benvenuto nel canale ufficiale di doveguardarlo!</b>",
            "",
            "Qui scopri <b>dove guardare in Italia</b> i nuovi film e le nuove serie appena arrivati sulle piattaforme: "
            "Netflix, Prime Video, Disney+, NOW, Apple TV, RaiPlay e tutte le altre.",
            "",
            "📬 <b>Cosa trovi in ogni post</b>",
            "  ➜ 🖼 la locandina con i <b>loghi delle piattaforme</b> dove c'è",
            "  ➜ 🎭 genere, anno, durata e ⭐ voto",
            "  ➜ 📖 la trama (tocca il riquadro per aprirla)",
            "  ➜ 💶 se è <b>incluso nell'abbonamento</b>, <b>a noleggio</b> o <b>da acquistare</b>",
            "",
            "👇 <b>I pulsanti sotto ogni post</b>",
            "  ➜ 📍 <b>Dove guardarlo</b>: apre la scheda sul sito con prezzi e qualità",
            "  ➜ ▶️ <b>Trailer</b>: il trailer ufficiale",
        ]
        if has_chat:
            lines.append("  ➜ 💬 <b>Parliamone</b>: la chat della community")
        lines += [
            "",
            "⏱ I post arrivano <b>in automatico</b> appena un titolo è disponibile in Italia: "
            "niente film solo al cinema, niente titoli non ancora usciti.",
            "",
            "🔔 Attiva le notifiche del canale per non perderti le novità.",
        ]
        if has_chat:
            lines.append("💬 Vuoi consigli o parlarne con altri? Entra nella chat (con regole per una community rispettosa).")
        lines += ["", f"🌐 <b>{SITE.replace('https://', '')}</b> — il catalogo completo, gratis."]
        buttons = [[{"text": "🌐 Apri doveguardarlo", "url": SITE}]]
        if has_chat:
            buttons[0].append({"text": "💬 Entra nella chat", "url": chat_link})
        try:
            sent = await tg("sendMessage", {
                "chat_id": cfg["channel"], "parse_mode": "HTML", "disable_web_page_preview": True,
                "text": "\n".join(lines), "reply_markup": {"inline_keyboard": buttons},
            })
        except Exception as exc:
            raise HTTPException(400, str(exc))
        try:  # fissato in cima al canale, se il bot ha il permesso
            await tg("pinChatMessage", {"chat_id": cfg["channel"], "message_id": sent.get("message_id"), "disable_notification": True})
        except Exception:
            pass
        return {"ok": True}

    @app.post("/api/admin/telegram/run")
    async def telegram_run(data: dict = Body(default={}), admin=Depends(core.get_current_admin)):
        result = await run_once(force_send=bool((data or {}).get("send_current")))
        state["last_result"] = result
        return result

    return loop
