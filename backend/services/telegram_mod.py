"""
Moderazione automatica del gruppo Telegram di doveguardarlo.

Un bot (TELEGRAM_MOD_BOT_TOKEN, oppure lo stesso del canale se manca) legge i
messaggi del gruppo tramite webhook e applica le regole della community:
messaggio cancellato + ammonizione; alla terza ammonizione l'utente è bannato.
Gli amministratori del gruppo possono anche usare /ammonisci, /perdona,
/ammonizioni e /regole.
"""
import hashlib
import hmac
import html
import logging
import os
import re
import time
from datetime import datetime, timezone

import httpx
from fastapi import Body, Depends, HTTPException, Request

log = logging.getLogger("telegram_mod")

SITE = os.environ.get("PUBLIC_SITE_URL", "https://doveguardarlo.eu").rstrip("/")
MAX_WARNINGS_DEFAULT = 3

DEFAULT_RULES = [
    "Rispetto per tutti: niente insulti, offese, razzismo o discriminazioni.",
    "Niente pirateria: vietati link o richieste di siti pirata, torrent, streaming illegali.",
    "Niente spam né pubblicità: link esterni solo se c'entrano con film e serie (no inviti ad altri gruppi o canali).",
    "Niente spoiler senza avviso: scrivi «SPOILER» prima di raccontare il finale.",
    "Niente flood: non mandare tanti messaggi di fila.",
    "Niente contenuti volgari, violenti o per adulti.",
]

PIRACY = [
    "torrent", "magnet:", "cb01", "altadefinizione", "streamingcommunity", "streaming community", "guardaserie",
    "eurostreaming", "ilgeniodellostreaming", "il genio dello streaming", "piratebay", "pirate bay", "1337x",
    "filmpertutti", "tantifilm", "casacinema", "film gratis", "vedere gratis", "guardare gratis", "streaming gratis",
    "iptv", "pezzotto", "link pirata", "scaricare film", "download film",
]
INSULTS = [
    "coglion", "stronz", "vaffanc", "fanculo", "bastard", "puttan", "troia", "merda", "deficiente", "imbecill",
    "ritardat", "mongolo", "frocio", "negro", "cazzo", "minchia", "porco dio", "porcodio", "dio cane", "diocane",
    "madonna puttana", "figa", "zoccola", "cornuto",
]
ALLOWED_LINKS = ("doveguardarlo.eu", "t.me/doveguardarlo", "@doveguardarlo", "youtube.com", "youtu.be",
                 "netflix.com", "primevideo.com", "disneyplus.com", "raiplay.it", "mediasetinfinity", "nowtv.it",
                 "apple.com", "paramountplus.com", "imdb.com", "themoviedb.org")

REASON_TEXT = {
    "piracy": "pirateria (regola 2)",
    "insult": "linguaggio offensivo (regola 1)",
    "link": "spam o link non consentiti (regola 3)",
    "forward": "pubblicità da altri canali (regola 3)",
    "flood": "flood, troppi messaggi di fila (regola 5)",
    "manual": "violazione del regolamento",
}


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").lower())


def install_telegram_mod(app, core):
    settings_col = core.db["telegram_mod_settings"]
    warns_col = core.db["telegram_warns"]
    log_col = core.db["telegram_mod_log"]
    flood: dict = {}

    def token() -> str:
        return (os.environ.get("TELEGRAM_MOD_BOT_TOKEN") or os.environ.get("TELEGRAM_BOT_TOKEN") or "").strip()

    def secret() -> str:
        return hashlib.sha256(("dg-mod:" + token()).encode()).hexdigest()[:40]

    def settings() -> dict:
        doc = settings_col.find_one({"_id": "mod"}) or {}
        return {
            "enabled": bool(doc.get("enabled")),
            "chat_id": doc.get("chat_id"),
            "chat_title": doc.get("chat_title") or "",
            "rules": doc.get("rules") or DEFAULT_RULES,
            "max_warnings": int(doc.get("max_warnings") or MAX_WARNINGS_DEFAULT),
            "check_piracy": doc.get("check_piracy", True),
            "check_insults": doc.get("check_insults", True),
            "check_links": doc.get("check_links", True),
            "check_flood": doc.get("check_flood", True),
            "welcome": doc.get("welcome", True),
            "delete_channel_copies": doc.get("delete_channel_copies", True),
        }

    async def tg(method: str, payload: dict) -> dict:
        if not token():
            raise RuntimeError("Manca il token del bot di moderazione")
        async with httpx.AsyncClient(timeout=20) as client:
            res = await client.post(f"https://api.telegram.org/bot{token()}/{method}", json=payload)
        data = res.json() if "json" in res.headers.get("content-type", "") else {}
        if not data.get("ok"):
            raise RuntimeError(data.get("description") or f"Telegram {res.status_code}")
        return data.get("result")

    async def safe(method: str, payload: dict):
        try:
            return await tg(method, payload)
        except Exception as exc:
            log.info("telegram mod %s: %s", method, exc)
            return None

    def rules_text(cfg) -> str:
        lines = ["📜 <b>Regole della community di doveguardarlo</b>", ""]
        lines += [f"{i}. {html.escape(rule)}" for i, rule in enumerate(cfg["rules"], 1)]
        lines += ["", f"⚠️ Chi non le rispetta riceve un'ammonizione: alla <b>{cfg['max_warnings']}ª</b> viene bannato.",
                  f"🌐 {SITE}"]
        return "\n".join(lines)

    def mention(user: dict) -> str:
        name = html.escape(user.get("first_name") or user.get("username") or "utente")
        return f'<a href="tg://user?id={user.get("id")}">{name}</a>'

    async def is_admin(chat_id, user_id) -> bool:
        member = await safe("getChatMember", {"chat_id": chat_id, "user_id": user_id})
        return bool(member and member.get("status") in ("creator", "administrator"))

    def violation(msg: dict, cfg: dict):
        text = _norm(msg.get("text") or msg.get("caption") or "")
        if cfg["check_piracy"] and any(word in text for word in PIRACY):
            return "piracy"
        if cfg["check_insults"] and any(word in text for word in INSULTS):
            return "insult"
        if cfg["check_links"]:
            origin = msg.get("forward_origin") or {}
            if msg.get("forward_from_chat") or origin.get("type") == "channel":
                return "forward"
            links = re.findall(r"(?:https?://|www\.|t\.me/|telegram\.me/)\S+|@\w{5,}", text)
            if any(not any(ok in link for ok in ALLOWED_LINKS) for link in links):
                return "link"
        if cfg["check_flood"]:
            key = (msg["chat"]["id"], msg["from"]["id"])
            now = time.time()
            stamps = [t for t in flood.get(key, []) if now - t < 10] + [now]
            flood[key] = stamps
            if len(stamps) >= 6:
                flood[key] = []
                return "flood"
        return None

    async def warn(chat_id, user: dict, reason: str, cfg: dict, by: str = "bot"):
        key = f"{chat_id}:{user['id']}"
        now = datetime.now(timezone.utc).isoformat()
        doc = warns_col.find_one_and_update(
            {"_id": key},
            {"$inc": {"count": 1},
             "$set": {"chat_id": chat_id, "user_id": user["id"], "name": user.get("first_name") or "",
                      "username": user.get("username") or "", "updated_at": now},
             "$push": {"history": {"reason": reason, "at": now, "by": by}}},
            upsert=True, return_document=True,
        ) or {}
        count = int(doc.get("count") or 1)
        limit = cfg["max_warnings"]
        log_col.insert_one({"at": now, "user_id": user["id"], "name": user.get("first_name") or "", "reason": reason, "count": count})
        if count >= limit:
            await safe("banChatMember", {"chat_id": chat_id, "user_id": user["id"]})
            warns_col.update_one({"_id": key}, {"$set": {"banned": True}})
            await safe("sendMessage", {"chat_id": chat_id, "parse_mode": "HTML",
                                       "text": f"⛔ {mention(user)} è stato <b>bannato</b>: {count}/{limit} ammonizioni ({REASON_TEXT.get(reason, reason)})."})
        else:
            await safe("sendMessage", {"chat_id": chat_id, "parse_mode": "HTML",
                                       "text": f"⚠️ {mention(user)} ammonizione <b>{count}/{limit}</b>: {REASON_TEXT.get(reason, reason)}.\n"
                                               f"Alla {limit}ª si viene bannati. Scrivi /regole per leggere il regolamento."})

    async def handle_command(msg: dict, cfg: dict) -> bool:
        text = (msg.get("text") or "").strip()
        if not text.startswith("/"):
            return False
        cmd = text.split()[0].split("@")[0].lower()
        chat_id = msg["chat"]["id"]
        if cmd in ("/regole", "/rules", "/start"):
            await safe("sendMessage", {"chat_id": chat_id, "parse_mode": "HTML", "text": rules_text(cfg), "disable_web_page_preview": True})
            return True
        if cmd in ("/ammonisci", "/perdona", "/ammonizioni"):
            if not await is_admin(chat_id, msg["from"]["id"]):
                return True
            target = (msg.get("reply_to_message") or {}).get("from")
            if not target:
                await safe("sendMessage", {"chat_id": chat_id, "text": "Rispondi al messaggio della persona interessata."})
                return True
            key = f"{chat_id}:{target['id']}"
            if cmd == "/ammonisci":
                await safe("deleteMessage", {"chat_id": chat_id, "message_id": msg["reply_to_message"]["message_id"]})
                await warn(chat_id, target, "manual", cfg, by=str(msg["from"]["id"]))
            elif cmd == "/perdona":
                warns_col.update_one({"_id": key}, {"$set": {"count": 0, "banned": False}})
                await safe("sendMessage", {"chat_id": chat_id, "parse_mode": "HTML", "text": f"✅ Ammonizioni di {mention(target)} azzerate."})
            else:
                doc = warns_col.find_one({"_id": key}) or {}
                await safe("sendMessage", {"chat_id": chat_id, "parse_mode": "HTML",
                                           "text": f"{mention(target)} ha {int(doc.get('count') or 0)}/{cfg['max_warnings']} ammonizioni."})
            await safe("deleteMessage", {"chat_id": chat_id, "message_id": msg["message_id"]})
            return True
        return False

    @app.post("/api/telegram/mod/{key}")
    async def telegram_mod_webhook(key: str, request: Request):
        if not token() or not hmac.compare_digest(key, secret()):
            raise HTTPException(404)
        if request.headers.get("x-telegram-bot-api-secret-token") != secret():
            raise HTTPException(403)
        update = await request.json()
        cfg = settings()

        # Il bot è stato aggiunto a un gruppo: lo ricordiamo come gruppo della community.
        member = update.get("my_chat_member")
        if member and member.get("chat", {}).get("type") in ("group", "supergroup"):
            if member.get("new_chat_member", {}).get("status") in ("administrator", "member"):
                settings_col.update_one({"_id": "mod"}, {"$set": {"chat_id": member["chat"]["id"], "chat_title": member["chat"].get("title") or ""}}, upsert=True)
            return {"ok": True}

        msg = update.get("message") or update.get("edited_message")
        if not msg or msg.get("chat", {}).get("type") not in ("group", "supergroup"):
            return {"ok": True}
        if not cfg["chat_id"]:
            settings_col.update_one({"_id": "mod"}, {"$set": {"chat_id": msg["chat"]["id"], "chat_title": msg["chat"].get("title") or ""}}, upsert=True)
            cfg["chat_id"] = msg["chat"]["id"]
        if msg["chat"]["id"] != cfg["chat_id"]:
            return {"ok": True}

        # Nuovi iscritti: benvenuto con le regole.
        if msg.get("new_chat_members") and cfg["welcome"]:
            names = ", ".join(mention(u) for u in msg["new_chat_members"] if not u.get("is_bot"))
            if names:
                await safe("sendMessage", {"chat_id": msg["chat"]["id"], "parse_mode": "HTML", "disable_web_page_preview": True,
                                           "text": f"👋 Benvenuto {names}!\n\n" + rules_text(cfg)})
            return {"ok": True}

        # Copie automatiche dei post del canale: nel gruppo si chiacchiera, i post restano nel canale.
        if msg.get("is_automatic_forward"):
            if cfg["delete_channel_copies"]:
                await safe("deleteMessage", {"chat_id": msg["chat"]["id"], "message_id": msg["message_id"]})
            return {"ok": True}
        if not cfg["enabled"] or not msg.get("from") or msg["from"].get("is_bot"):
            return {"ok": True}
        if msg.get("sender_chat"):
            return {"ok": True}
        if await handle_command(msg, cfg):
            return {"ok": True}
        reason = violation(msg, cfg)
        if reason and not await is_admin(msg["chat"]["id"], msg["from"]["id"]):
            await safe("deleteMessage", {"chat_id": msg["chat"]["id"], "message_id": msg["message_id"]})
            await warn(msg["chat"]["id"], msg["from"], reason, cfg)
        return {"ok": True}

    @app.get("/api/public/telegram/health")
    async def telegram_health():
        """Stato del collegamento Telegram (autorizzato dal proprietario): solo sì/no e numeri, mai i token."""
        feed = core.db["telegram_settings"].find_one({"_id": "telegram"}) or {}
        cfg = settings()
        ftoken = (os.environ.get("TELEGRAM_BOT_TOKEN") or "").strip()
        out = {
            "channel_bot_token": bool(ftoken),
            "mod_bot_token_separate": bool((os.environ.get("TELEGRAM_MOD_BOT_TOKEN") or "").strip()),
            "channel": feed.get("channel") or "",
            "channel_auto_publish": bool(feed.get("enabled")),
            "chat_link_set": bool(feed.get("chat_link")),
            "chat_link_is_channel": (feed.get("chat_link") or "").rstrip("/").lower().endswith("t.me/doveguardarlo"),
            "posts_published": core.db["telegram_posts"].count_documents({"baseline": {"$ne": True}}),
            "titles_marked_seen": core.db["telegram_posts"].count_documents({"baseline": True}),
            "group_detected": bool(cfg["chat_id"]),
            "group_title": cfg["chat_title"],
            "moderation_enabled": cfg["enabled"],
            "rules": len(cfg["rules"]),
        }
        async with httpx.AsyncClient(timeout=15) as client:
            if ftoken and feed.get("channel"):
                try:
                    me = (await client.get(f"https://api.telegram.org/bot{ftoken}/getMe")).json().get("result") or {}
                    out["channel_bot"] = me.get("username")
                    member = (await client.get(f"https://api.telegram.org/bot{ftoken}/getChatMember",
                                               params={"chat_id": feed["channel"], "user_id": me.get("id")})).json()
                    result = member.get("result") or {}
                    out["channel_bot_status"] = result.get("status") or member.get("description")
                    out["channel_bot_can_post"] = bool(result.get("can_post_messages"))
                    out["channel_bot_can_pin"] = bool(result.get("can_pin_messages") or result.get("can_edit_messages"))
                except Exception:
                    out["channel_bot_error"] = True
            if token():
                try:
                    me = await tg("getMe", {})
                    out["mod_bot"] = me.get("username")
                    info = await tg("getWebhookInfo", {})
                    out["moderation_webhook"] = bool(info.get("url"))
                    out["moderation_webhook_error"] = info.get("last_error_message") or ""
                    if cfg["chat_id"]:
                        member = await safe("getChatMember", {"chat_id": cfg["chat_id"], "user_id": me.get("id")})
                        if member:
                            out["mod_bot_in_group"] = member.get("status")
                            out["mod_bot_can_delete"] = bool(member.get("can_delete_messages"))
                            out["mod_bot_can_ban"] = bool(member.get("can_restrict_members"))
                            out["mod_bot_can_pin"] = bool(member.get("can_pin_messages"))
                except Exception:
                    out["mod_bot_error"] = True
        return out

    # ---------------- admin ----------------
    @app.get("/api/admin/telegram/mod")
    async def mod_status(admin=Depends(core.get_current_admin)):
        cfg = settings()
        bot = None
        hook = None
        if token():
            try:
                me = await tg("getMe", {})
                bot = {"username": me.get("username"), "separate": bool(os.environ.get("TELEGRAM_MOD_BOT_TOKEN"))}
                info = await tg("getWebhookInfo", {})
                hook = {"active": bool(info.get("url")), "pending": info.get("pending_update_count", 0), "error": info.get("last_error_message")}
            except Exception as exc:
                bot = {"error": str(exc)}
        warned = list(warns_col.find({"count": {"$gt": 0}}, {"_id": 0, "history": 0}).sort("updated_at", -1).limit(30))
        recent = list(log_col.find({}, {"_id": 0}).sort("at", -1).limit(15))
        return {"token_set": bool(token()), "bot": bot, "webhook": hook, **cfg, "warned": warned, "recent": recent,
                "reasons": REASON_TEXT}

    @app.put("/api/admin/telegram/mod")
    async def mod_save(data: dict = Body(...), admin=Depends(core.get_current_admin)):
        update = {}
        for flag in ("enabled", "check_piracy", "check_insults", "check_links", "check_flood", "welcome", "delete_channel_copies"):
            if flag in data:
                update[flag] = bool(data[flag])
        if "max_warnings" in data:
            update["max_warnings"] = min(10, max(1, int(data["max_warnings"] or 3)))
        if "rules" in data:
            rules = [str(r).strip() for r in (data["rules"] or []) if str(r).strip()]
            update["rules"] = rules[:15] or DEFAULT_RULES
        settings_col.update_one({"_id": "mod"}, {"$set": update}, upsert=True)
        return {"ok": True, **settings()}

    @app.post("/api/admin/telegram/mod/connect")
    async def mod_connect(admin=Depends(core.get_current_admin)):
        try:
            await tg("setWebhook", {
                "url": f"{SITE}/api/telegram/mod/{secret()}",
                "secret_token": secret(),
                "allowed_updates": ["message", "edited_message", "my_chat_member"],
                "drop_pending_updates": True,
            })
        except Exception as exc:
            raise HTTPException(400, str(exc))
        return {"ok": True}

    @app.post("/api/admin/telegram/mod/rules")
    async def mod_post_rules(admin=Depends(core.get_current_admin)):
        cfg = settings()
        if not cfg["chat_id"]:
            raise HTTPException(400, "Aggiungi prima il bot al gruppo come amministratore")
        try:
            sent = await tg("sendMessage", {"chat_id": cfg["chat_id"], "parse_mode": "HTML", "text": rules_text(cfg), "disable_web_page_preview": True})
            await safe("pinChatMessage", {"chat_id": cfg["chat_id"], "message_id": sent.get("message_id"), "disable_notification": True})
        except Exception as exc:
            raise HTTPException(400, str(exc))
        return {"ok": True}

    @app.post("/api/admin/telegram/mod/reset")
    async def mod_reset(data: dict = Body(...), admin=Depends(core.get_current_admin)):
        cfg = settings()
        user_id = int(data.get("user_id"))
        chat_id = data.get("chat_id") or cfg["chat_id"]
        warns_col.update_one({"_id": f"{chat_id}:{user_id}"}, {"$set": {"count": 0, "banned": False}})
        if data.get("unban") and chat_id:
            await safe("unbanChatMember", {"chat_id": chat_id, "user_id": user_id, "only_if_banned": True})
        return {"ok": True}
