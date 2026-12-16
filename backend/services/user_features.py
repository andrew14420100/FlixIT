"""
Funzioni per gli utenti:
- «Le mie piattaforme»: gli abbonamenti scelti dall'utente (evidenziati e filtrabili nel sito);
- «Avvisami quando esce»: notifica sul sito (e su Telegram, se collegato) quando un titolo
  di «In arrivo!» esce davvero sulla piattaforma;
- avvisi di calo prezzo: controllo dei prezzi di noleggio/acquisto (JustWatch) ogni 6 ore;
- collegamento dell'account a Telegram tramite il bot del canale (/start <codice>).
I token dei bot restano su Render: qui si leggono solo dalle variabili d'ambiente.
"""
import asyncio
import hashlib
import hmac
import html
import logging
import os
import re
import secrets
import unicodedata
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx
from fastapi import Body, Depends, HTTPException, Request

log = logging.getLogger("user_features")
SITE = os.environ.get("PUBLIC_SITE_URL", "https://doveguardarlo.eu").rstrip("/")

# Abbonamenti che l'utente può scegliere (id dei provider TMDB per l'Italia).
PLATFORMS = [
    (8, "Netflix"), (119, "Prime Video"), (337, "Disney+"), (350, "Apple TV"), (1899, "HBO Max"),
    (39, "NOW"), (29, "Sky Go"), (531, "Paramount+"), (222, "RaiPlay"), (359, "Mediaset Infinity"),
    (109, "TIMVISION"), (524, "Discovery+"), (11, "MUBI"), (283, "Crunchyroll"), (300, "Pluto TV"),
]
ALIASES = {
    "amazonprimevideo": "Prime Video", "primevideo": "Prime Video", "disneyplus": "Disney+", "appletvplus": "Apple TV",
    "appletv": "Apple TV", "paramountplus": "Paramount+", "nowtv": "NOW", "now": "NOW", "skygo": "Sky Go",
    "timvision": "TIMVISION", "raiplay": "RaiPlay", "mediasetinfinity": "Mediaset Infinity", "discoveryplus": "Discovery+",
    "discovery": "Discovery+", "netflix": "Netflix", "hbomax": "HBO Max", "max": "HBO Max", "mubi": "MUBI",
    "crunchyroll": "Crunchyroll", "plutotv": "Pluto TV",
}
# Dal più lungo al più corto e applicati in loop: con l'ordine sbagliato
# «Netflix basic with Ads» perdeva solo « with ads» e diventava la piattaforma
# inesistente «Netflix basic», separata dalla fila Netflix.
SUFFIXES = (" standard with ads", " basic with ads", " amazon channel", " apple tv channel",
            " with ads", " basic", " standard")
# Varianti TMDB con id proprio che sono la stessa piattaforma canonica.
PROVIDER_ID_ALIASES = {1796: "Netflix"}  # Netflix basic with Ads
PLATFORM_BY_ID = {**{pid: name for pid, name in PLATFORMS}, **PROVIDER_ID_ALIASES}
KNOWN_PLATFORMS = {name for _, name in PLATFORMS}


def _norm(text) -> str:
    value = unicodedata.normalize("NFKD", str(text or ""))
    value = "".join(ch for ch in value if not unicodedata.combining(ch)).casefold()
    return re.sub(r"[^a-z0-9+]", "", value).replace("+", "plus")


def platform_name(provider_name: str) -> str:
    """«HBO Max Amazon Channel» → «HBO Max»; «Amazon Prime Video» → «Prime Video»."""
    raw = " ".join(str(provider_name or "").split())
    changed = True
    while changed:
        changed = False
        low = raw.casefold()
        for suffix in SUFFIXES:
            if low.endswith(suffix) and len(raw) > len(suffix):
                raw = raw[: -len(suffix)].strip()
                changed = True
                break
    return ALIASES.get(_norm(raw), raw)


def provider_platform(prov: dict) -> str:
    """Piattaforma canonica di un provider TMDB IT: prima l'id (inequivocabile),
    poi il nome normalizzato per canali/varianti con id proprio."""
    by_id = PLATFORM_BY_ID.get(prov.get("provider_id"))
    return by_id or platform_name(prov.get("provider_name"))


def install_user_features(app, core):
    users = core.users
    release_alerts = core.db["release_alerts"]
    price_alerts = core.db["price_alerts"]
    provider_cache = core.db["provider_cache"]
    tg_links = core.db["telegram_links"]
    tg_codes = core.db["telegram_link_codes"]
    for col, idx in ((release_alerts, [("user_id", 1), ("key", 1)]), (price_alerts, [("user_id", 1), ("key", 1)])):
        try:
            col.create_index(idx, unique=True)
        except Exception:
            pass
    state = {"logos": {}, "bot": None, "webhook_ok": False}

    def bot_token() -> str:
        return (os.environ.get("TELEGRAM_BOT_TOKEN") or "").strip()

    def webhook_secret() -> str:
        return hashlib.sha256(("dg-user-bot:" + bot_token()).encode()).hexdigest()[:40]

    async def tg(method: str, payload: dict):
        token = bot_token()
        if not token:
            return None
        try:
            async with httpx.AsyncClient(timeout=20) as client:
                res = await client.post(f"https://api.telegram.org/bot{token}/{method}", json=payload)
            data = res.json() if "json" in res.headers.get("content-type", "") else {}
            return data.get("result") if data.get("ok") else None
        except Exception as exc:
            log.info("telegram %s: %s", method, exc)
            return None

    async def tmdb(endpoint, params=None):
        try:
            return await core.fetch_tmdb_data(endpoint, dict(params or {})) or {}
        except Exception:
            return {}

    # ------------------------------------------------------------------ piattaforme
    async def logos() -> dict:
        if state["logos"]:
            return state["logos"]
        out = {}
        for kind in ("tv", "movie"):
            data = await tmdb(f"/watch/providers/{kind}", {"watch_region": "IT"})
            for prov in data.get("results") or []:
                if prov.get("logo_path"):
                    out.setdefault(platform_name(prov.get("provider_name")), prov["logo_path"])
        state["logos"] = out
        return out

    @app.get("/api/public/platforms")
    async def public_platforms():
        logo = await logos()
        return {"items": [{"id": pid, "name": name, "logo": logo.get(name)} for pid, name in PLATFORMS]}

    async def providers_of(kind: str, tmdb_id: int) -> list:
        """Piattaforme in abbonamento/gratis in Italia per un titolo (cache di 24 ore)."""
        # v3: scarta le liste in cache precedenti (suffissi «Netflix basic» e
        # provider non canonici), che resterebbero sbagliate 24 ore.
        key = f"v3:{kind}:{tmdb_id}"
        doc = provider_cache.find_one({"_id": key})
        at = (doc or {}).get("at")
        if isinstance(at, datetime) and at.tzinfo is None:
            at = at.replace(tzinfo=timezone.utc)
        if doc and isinstance(at, datetime) and datetime.now(timezone.utc) - at < timedelta(hours=24):
            return doc.get("names") or []
        data = await tmdb(f"/{kind}/{tmdb_id}/watch/providers")
        italy = (data.get("results") or {}).get("IT") or {}
        names = []
        for group in ("flatrate", "free", "ads"):
            for prov in sorted(italy.get(group) or [], key=lambda p: p.get("display_priority") or 99):
                name = provider_platform(prov)
                # Solo piattaforme canoniche note: un provider IT sconosciuto
                # non deve creare una fila né far entrare il titolo altrove.
                if name in KNOWN_PLATFORMS and name not in names:
                    names.append(name)
        if data:
            provider_cache.update_one({"_id": key}, {"$set": {"names": names, "at": datetime.now(timezone.utc)}}, upsert=True)
        return names

    @app.post("/api/public/providers")
    async def public_providers(data: dict = Body(...)):
        wanted = []
        for it in (data.get("items") or [])[:300]:
            try:
                pair = ("tv" if it.get("type") == "tv" else "movie", int(it.get("id") or it.get("tmdbId")))
            except (TypeError, ValueError):
                continue
            if pair[1] > 0 and pair not in wanted:
                wanted.append(pair)
        sem = asyncio.Semaphore(10)

        async def one(kind, tid):
            async with sem:
                return await providers_of(kind, tid)

        found = await asyncio.gather(*(one(k, i) for k, i in wanted))
        return {"providers": {f"{k}:{i}": names for (k, i), names in zip(wanted, found)}}

    @app.put("/api/user/platforms")
    async def save_platforms(data: dict = Body(...), user=Depends(core.get_current_user)):
        valid = {name for _, name in PLATFORMS}
        names = [n for n in (data.get("platforms") or []) if n in valid][:20]
        users.update_one({"id": user["id"]}, {"$set": {"platforms": names}})
        return {"platforms": names}

    # Qualità dei trailer scelta nelle impostazioni dell'account (vale su tutti i dispositivi).
    VIDEO_QUALITY = ("auto", "max", "saver")

    @app.put("/api/user/video-quality")
    async def save_video_quality(data: dict = Body(...), user=Depends(core.get_current_user)):
        value = str(data.get("quality") or "")
        if value not in VIDEO_QUALITY:
            raise HTTPException(400, "Preferenza non valida")
        users.update_one({"id": user["id"]}, {"$set": {"video_quality": value}})
        return {"quality": value}

    # ------------------------------------------------------------------ avvisi
    @app.get("/api/user/alerts")
    async def my_alerts(user=Depends(core.get_current_user)):
        fresh = users.find_one({"id": user["id"]}, {"_id": 0, "platforms": 1, "video_quality": 1}) or {}
        return {
            "release": [a["key"] for a in release_alerts.find({"user_id": user["id"], "notified": {"$ne": True}}, {"key": 1})],
            "price": [{"key": a["key"], "title": a.get("title"), "best": a.get("best")} for a in price_alerts.find({"user_id": user["id"]})],
            "telegram": bool(tg_links.find_one({"_id": user["id"]})),
            "platforms": fresh.get("platforms") or [],
            "video_quality": fresh.get("video_quality") or "auto",
        }

    def alert_key(data: dict) -> tuple:
        kind = "tv" if data.get("type") == "tv" else "movie"
        try:
            tid = int(data.get("tmdbId") or data.get("id"))
        except (TypeError, ValueError):
            raise HTTPException(400, "Titolo non valido")
        return kind, tid

    @app.post("/api/user/alerts/release")
    async def add_release_alert(data: dict = Body(...), user=Depends(core.get_current_user)):
        kind, tid = alert_key(data)
        release_alerts.update_one({"user_id": user["id"], "key": f"{kind}:{tid}"}, {"$set": {
            "type": kind, "tmdbId": tid, "title": str(data.get("title") or "")[:200], "notified": False,
            "created_at": datetime.now(timezone.utc)}}, upsert=True)
        return {"ok": True}

    @app.delete("/api/user/alerts/release/{kind}/{tid}")
    async def remove_release_alert(kind: str, tid: int, user=Depends(core.get_current_user)):
        release_alerts.delete_one({"user_id": user["id"], "key": f"{'tv' if kind == 'tv' else 'movie'}:{tid}"})
        return {"ok": True}

    @app.post("/api/user/alerts/price")
    async def add_price_alert(data: dict = Body(...), user=Depends(core.get_current_user)):
        kind, tid = alert_key(data)
        best = await best_price(kind, tid, [data.get("title"), data.get("original_title")], data.get("year"))
        price_alerts.update_one({"user_id": user["id"], "key": f"{kind}:{tid}"}, {"$set": {
            "type": kind, "tmdbId": tid, "title": str(data.get("title") or "")[:200],
            "original_title": str(data.get("original_title") or "")[:200], "year": data.get("year"),
            "best": best, "created_at": datetime.now(timezone.utc)}}, upsert=True)
        return {"ok": True, "best": best}

    @app.delete("/api/user/alerts/price/{kind}/{tid}")
    async def remove_price_alert(kind: str, tid: int, user=Depends(core.get_current_user)):
        price_alerts.delete_one({"user_id": user["id"], "key": f"{'tv' if kind == 'tv' else 'movie'}:{tid}"})
        return {"ok": True}

    async def send_to_user(user_id: str, title: str, body: str, link: str, ntype: str):
        try:
            import support
            support.notify("user", ntype, title, body, link, user_id=user_id)
        except Exception as exc:
            log.info("notify: %s", exc)
        linked = tg_links.find_one({"_id": user_id})
        if linked:
            await tg("sendMessage", {
                "chat_id": linked["chat_id"], "parse_mode": "HTML", "disable_web_page_preview": False,
                "text": f"<b>{html.escape(title)}</b>\n{html.escape(body)}",
                "reply_markup": {"inline_keyboard": [[{"text": "📍 Dove guardarlo", "url": SITE + link}]]},
            })

    async def on_title_released(item: dict):
        """Chiamato da «In arrivo!» quando la piattaforma ha davvero pubblicato il titolo."""
        key = f"{item.get('type')}:{item.get('tmdbId')}"
        platform = item.get("platform") or (item.get("coming") or {}).get("platform") or "la sua piattaforma"
        link = f"/browse/{item.get('type')}/{item.get('tmdbId')}"
        for alert in list(release_alerts.find({"key": key, "notified": {"$ne": True}})):
            await send_to_user(alert["user_id"], f"{item.get('title') or alert.get('title')} è uscito!",
                               f"Ora lo trovi su {platform}.", link, "release")
            release_alerts.update_one({"_id": alert["_id"]}, {"$set": {"notified": True, "notified_at": datetime.now(timezone.utc)}})

    core.on_title_released = on_title_released

    # ------------------------------------------------------------------ prezzi
    async def best_price(kind: str, tid: int, titles: list, year=None) -> Optional[dict]:
        """Prezzo più basso di noleggio e di acquisto oggi (JustWatch)."""
        try:
            import justwatch_offers
            groups = await justwatch_offers.offers_for(kind, tid, [t for t in titles if t], int(year) if year else None, fresh=True)
        except Exception:
            return None
        if groups is None:
            return None
        best = {}
        for group in ("rent", "buy"):
            for row in groups.get(group) or []:
                for opt in row.get("options") or []:
                    price = opt.get("price")
                    if price and (group not in best or price < best[group]["price"]):
                        best[group] = {"price": price, "platform": row.get("name"), "quality": opt.get("quality")}
        return best

    def euro(value) -> str:
        return f"{value:.2f}".replace(".", ",") + " €"

    async def check_prices() -> int:
        sent = 0
        seen: dict = {}
        for alert in list(price_alerts.find({})):
            key = alert["key"]
            if key not in seen:
                seen[key] = await best_price(alert["type"], alert["tmdbId"], [alert.get("title"), alert.get("original_title")], alert.get("year"))
                await asyncio.sleep(1)
            now = seen[key]
            if now is None:
                continue
            before = alert.get("best") or {}
            for group, label in (("rent", "a noleggio"), ("buy", "da acquistare")):
                old, new = (before.get(group) or {}).get("price"), (now.get(group) or {}).get("price")
                if old and new and new < old - 0.009:
                    await send_to_user(alert["user_id"], f"{alert.get('title')}: prezzo sceso!",
                                       f"{label.capitalize()} ora costa {euro(new)} su {now[group].get('platform')} (prima {euro(old)}).",
                                       f"/browse/{alert['type']}/{alert['tmdbId']}", "price")
                    sent += 1
            price_alerts.update_one({"_id": alert["_id"]}, {"$set": {"best": now, "checked_at": datetime.now(timezone.utc)}})
        return sent

    # ------------------------------------------------------------------ Telegram
    @app.post("/api/user/telegram/link")
    async def telegram_link(user=Depends(core.get_current_user)):
        if not bot_token():
            raise HTTPException(400, "Bot non configurato")
        if not state["bot"]:
            state["bot"] = await tg("getMe", {})
        username = (state["bot"] or {}).get("username")
        if not username:
            raise HTTPException(400, "Bot non raggiungibile")
        code = secrets.token_urlsafe(12).replace("-", "").replace("_", "")[:16]
        tg_codes.insert_one({"_id": code, "user_id": user["id"], "at": datetime.now(timezone.utc)})
        return {"url": f"https://t.me/{username}?start={code}"}

    @app.delete("/api/user/telegram/link")
    async def telegram_unlink(user=Depends(core.get_current_user)):
        tg_links.delete_one({"_id": user["id"]})
        return {"ok": True}

    @app.post("/api/telegram/user/{key}")
    async def telegram_user_webhook(key: str, request: Request):
        if not bot_token() or not hmac.compare_digest(key, webhook_secret()):
            raise HTTPException(404)
        if request.headers.get("x-telegram-bot-api-secret-token") != webhook_secret():
            raise HTTPException(403)
        update = await request.json()
        msg = update.get("message") or {}
        chat = msg.get("chat") or {}
        text = (msg.get("text") or "").strip()
        if chat.get("type") != "private" or not text.startswith("/start"):
            return {"ok": True}
        code = text.split(maxsplit=1)[1].strip() if " " in text else ""
        doc = tg_codes.find_one({"_id": code}) if code else None
        if doc and datetime.now(timezone.utc) - doc["at"].replace(tzinfo=timezone.utc) < timedelta(minutes=30):
            tg_links.update_one({"_id": doc["user_id"]}, {"$set": {"chat_id": chat["id"], "at": datetime.now(timezone.utc)}}, upsert=True)
            tg_codes.delete_one({"_id": code})
            await tg("sendMessage", {"chat_id": chat["id"], "parse_mode": "HTML", "text":
                "✅ <b>Account collegato!</b>\n\nTi scriverò qui quando esce un titolo che aspetti o quando cala il prezzo di un film che segui."})
        else:
            await tg("sendMessage", {"chat_id": chat["id"], "parse_mode": "HTML", "text":
                "👋 Ciao! Per ricevere qui i tuoi avvisi apri <b>doveguardarlo.eu</b>, tocca «Avvisami» su un titolo e poi «Ricevi anche su Telegram».",
                "reply_markup": {"inline_keyboard": [[{"text": "🌐 Apri doveguardarlo", "url": SITE}]]}})
        return {"ok": True}

    async def ensure_webhook():
        """Il bot del canale riceve solo i messaggi privati per collegare gli account."""
        mod = (os.environ.get("TELEGRAM_MOD_BOT_TOKEN") or "").strip()
        if state["webhook_ok"] or not bot_token() or not mod or mod == bot_token():
            return  # se il bot di moderazione usa lo stesso token, il webhook è già suo
        info = await tg("getWebhookInfo", {}) or {}
        url = f"{SITE}/api/telegram/user/{webhook_secret()}"
        if info.get("url") != url:
            ok = await tg("setWebhook", {"url": url, "secret_token": webhook_secret(), "allowed_updates": ["message"],
                                         "drop_pending_updates": True})
            state["webhook_ok"] = bool(ok)
        else:
            state["webhook_ok"] = True

    @app.get("/api/public/user-features/health")
    async def user_features_health():
        return {"telegram_webhook": state["webhook_ok"], "release_alerts": release_alerts.count_documents({}),
                "price_alerts": price_alerts.count_documents({}), "telegram_links": tg_links.count_documents({})}

    async def loop():
        await asyncio.sleep(75)
        last_prices = None
        while True:
            try:
                await ensure_webhook()
                if not last_prices or datetime.now(timezone.utc) - last_prices >= timedelta(hours=6):
                    await check_prices()
                    last_prices = datetime.now(timezone.utc)
            except Exception as exc:
                log.warning("user features loop: %s", exc)
            await asyncio.sleep(15 * 60)

    return loop
