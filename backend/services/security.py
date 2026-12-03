"""
Sicurezza degli account di Dove Guardarlo.

- Sessioni revocabili: ogni token porta la «versione di sessione» dell'utente (`sv`); alzarla
  invalida subito tutti i token già emessi (cambio password, «esci da tutti i dispositivi»,
  revoca da parte del superadmin).
- Limiti ai tentativi di accesso, salvati su MongoDB (reggono i riavvii).
- Verifica in due passaggi TOTP (RFC 6238, compatibile con Google Authenticator, 1Password,
  Authy…) con codici di recupero monouso. Implementata con la libreria standard.
- Password trapelate: chi ha ancora la password predefinita pubblicata nel repository viene
  bloccato finché non la cambia tramite un link di accesso.
- Registro degli eventi di sicurezza con attore e indirizzo IP.
"""
from __future__ import annotations

import base64
import contextvars
import hashlib
import hmac
import logging
import os
import secrets
import struct
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import HTTPException, Request

logger = logging.getLogger(__name__)

# Password pubblicate nel repository in passato: un account che le usa ancora è compromesso.
LEAKED_PASSWORDS = ("Admin123!",)

MIN_PASSWORD_LENGTH = 8
FAILED_LIMIT_PER_EMAIL = 5
FAILED_LIMIT_PER_IP = 25
FAILED_WINDOW = timedelta(minutes=15)
EVENTS_TTL_DAYS = 400
TOTP_STEP = 30
TOTP_DIGITS = 6
ISSUER = "Dove Guardarlo"

# Chi sta agendo e da dove: impostati per ogni richiesta, letti dal registro.
current_ip: contextvars.ContextVar[str] = contextvars.ContextVar("dg_ip", default="")
current_ua: contextvars.ContextVar[str] = contextvars.ContextVar("dg_ua", default="")
current_actor: contextvars.ContextVar[Optional[dict]] = contextvars.ContextVar("dg_actor", default=None)


def now() -> datetime:
    return datetime.now(timezone.utc)


def aware(value):
    """Il client MongoDB restituisce date senza fuso (UTC implicito): le rende confrontabili."""
    if isinstance(value, datetime) and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def iso(value) -> Optional[str]:
    value = aware(value)
    return value.isoformat().replace("+00:00", "Z") if isinstance(value, datetime) else value


def client_ip(request: Optional[Request]) -> str:
    """IP del visitatore. Il sito passa da Cloudflare, che lo mette in CF-Connecting-IP.
    È un dato dichiarato dal proxy: va usato per registro e limiti, non come prova d'identità."""
    if request is None:
        return current_ip.get()
    h = request.headers
    ip = h.get("cf-connecting-ip") or (h.get("x-forwarded-for") or "").split(",")[0].strip()
    if not ip and request.client:
        ip = request.client.host
    return (ip or "")[:64]


# ---------------------------------------------------------------- password

def password_problem(password: str) -> Optional[str]:
    """Motivo per cui una nuova password non va bene, oppure None."""
    pw = str(password or "")
    if len(pw) < MIN_PASSWORD_LENGTH:
        return f"La password deve avere almeno {MIN_PASSWORD_LENGTH} caratteri"
    if len(pw) > 200:
        return "La password è troppo lunga"
    if pw in LEAKED_PASSWORDS or pw.lower() in ("password", "password1", "12345678", "123456789", "qwertyuiop"):
        return "Questa password è troppo comune: scegline un'altra"
    return None


def uses_leaked_password(password_hash: str, bcrypt_mod) -> bool:
    try:
        stored = str(password_hash or "").encode()
        return any(bcrypt_mod.checkpw(p.encode(), stored) for p in LEAKED_PASSWORDS)
    except Exception:
        return False


# ---------------------------------------------------------------- TOTP

def new_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def _b32(secret: str) -> bytes:
    s = str(secret or "").upper().replace(" ", "")
    return base64.b32decode(s + "=" * (-len(s) % 8))


def totp_code(secret: str, step: int) -> str:
    digest = hmac.new(_b32(secret), struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(value % (10 ** TOTP_DIGITS)).zfill(TOTP_DIGITS)


def totp_match(secret: str, code: str, at: Optional[float] = None, window: int = 1) -> Optional[int]:
    """Passo temporale del codice se è valido (±window passi di 30 s), altrimenti None."""
    code = "".join(ch for ch in str(code or "") if ch.isdigit())
    if len(code) != TOTP_DIGITS:
        return None
    current = int((at if at is not None else time.time()) // TOTP_STEP)
    for step in range(current - window, current + window + 1):
        if hmac.compare_digest(totp_code(secret, step), code):
            return step
    return None


def otpauth_uri(secret: str, email: str) -> str:
    from urllib.parse import quote

    label = quote(f"{ISSUER}:{email}")
    return f"otpauth://totp/{label}?secret={secret}&issuer={quote(ISSUER)}&algorithm=SHA1&digits={TOTP_DIGITS}&period={TOTP_STEP}"


def qr_svg(data: str) -> str:
    import segno

    return segno.make(data, error="m").svg_inline(scale=5, border=2, dark="#000", light="#fff")


def new_recovery_codes(n: int = 10) -> list[str]:
    alphabet = "abcdefghjkmnpqrstuvwxyz23456789"
    return ["".join(secrets.choice(alphabet) for _ in range(4)) + "-" + "".join(secrets.choice(alphabet) for _ in range(4)) for _ in range(n)]


def hash_code(code: str) -> str:
    return hashlib.sha256(str(code or "").strip().lower().replace(" ", "").encode()).hexdigest()


def hash_token(token: str) -> str:
    return hashlib.sha256(str(token or "").encode()).hexdigest()


# ---------------------------------------------------------------- servizio

class Security:
    def __init__(self, db, bcrypt_mod):
        self.db = db
        self.bcrypt = bcrypt_mod
        self.users = db["users"]
        self.events = db["security_events"]
        self.attempts = db["login_attempts"]
        self.settings = db["security_settings"]
        self.migrations = db["migrations"]
        # Segreti della verifica in due passaggi in una collezione a parte: il documento utente
        # finisce in molte risposte API e non deve mai contenerli.
        self.mfa = db["mfa"]
        for create in (
            lambda: self.mfa.create_index("user_id", unique=True),
            lambda: self.events.create_index("at", expireAfterSeconds=EVENTS_TTL_DAYS * 86400),
            lambda: self.events.create_index([("type", 1), ("at", -1)]),
            lambda: self.events.create_index([("user_id", 1), ("at", -1)]),
            lambda: self.attempts.create_index("at", expireAfterSeconds=int(FAILED_WINDOW.total_seconds())),
            lambda: self.attempts.create_index([("key", 1), ("at", -1)]),
        ):
            try:
                create()
            except Exception as exc:  # indici già presenti con altre opzioni: non bloccare l'avvio
                logger.warning("security index: %s", exc)

    # -- registro
    def record(self, type_: str, user: Optional[dict] = None, details: Optional[dict] = None, *, email: str = "", ok: bool = True):
        actor = current_actor.get() or {}
        doc = {
            "id": str(uuid.uuid4()),
            "at": now(),
            "type": type_,
            "ok": bool(ok),
            "user_id": (user or {}).get("id"),
            "email": ((user or {}).get("email") or email or "").lower() or None,
            "actor_id": actor.get("id"),
            "actor_email": actor.get("email"),
            "ip": current_ip.get() or None,
            "user_agent": (current_ua.get() or "")[:200] or None,
            "details": details or {},
        }
        try:
            self.events.insert_one(doc)
        except Exception as exc:
            logger.warning("security event not saved: %s", exc)
        return doc

    # -- impostazioni
    def get_settings(self) -> dict:
        doc = self.settings.find_one({"_id": "main"}) or {}
        return {"require_admin_2fa": bool(doc.get("require_admin_2fa", False))}

    def set_settings(self, **values) -> dict:
        self.settings.update_one({"_id": "main"}, {"$set": {**values, "updated_at": now()}}, upsert=True)
        return self.get_settings()

    # -- limiti ai tentativi
    def _failures(self, key: str) -> int:
        return self.attempts.count_documents({"key": key, "at": {"$gte": now() - FAILED_WINDOW}})

    def check_rate(self, email: str):
        email = str(email or "").strip().lower()
        ip = current_ip.get()
        over = (email and self._failures("email:" + email) >= FAILED_LIMIT_PER_EMAIL) or (ip and self._failures("ip:" + ip) >= FAILED_LIMIT_PER_IP)
        if over:
            self.record("login_throttled", email=email, ok=False)
            raise HTTPException(status_code=429, detail={"code": "too_many_attempts", "message": "Troppi tentativi. Riprova tra 15 minuti."})

    def note_failure(self, email: str, reason: str, user: Optional[dict] = None):
        email = str(email or "").strip().lower()
        stamp = now()
        docs = [{"key": "email:" + email, "at": stamp}] if email else []
        if current_ip.get():
            docs.append({"key": "ip:" + current_ip.get(), "at": stamp})
        if docs:
            try:
                self.attempts.insert_many(docs)
            except Exception:
                pass
        self.record("login_failed", user, {"reason": reason}, email=email, ok=False)

    def clear_failures(self, email: str):
        try:
            self.attempts.delete_many({"key": "email:" + str(email or "").strip().lower()})
        except Exception:
            pass

    # -- accesso con password (+ secondo fattore)
    def authenticate(self, email: str, password: str, otp: str = "", *, admin_only: bool = False) -> dict:
        email = str(email or "").strip().lower()
        self.check_rate(email)
        user = self.users.find_one({"email": email})
        ok = bool(user) and self._check_password(user, password)
        if not ok:
            self.note_failure(email, "credenziali", user)
            raise HTTPException(status_code=401, detail="Email o password non corrette")
        if user.get("banned"):
            self.record("login_blocked", user, {"reason": "sospeso"}, ok=False)
            raise HTTPException(status_code=403, detail={"code": "banned", "message": "Account sospeso", "reason": user.get("ban_reason") or ""})
        if user.get("login_locked"):
            self.record("login_blocked", user, {"reason": (user.get("login_locked") or {}).get("reason")}, ok=False)
            raise HTTPException(status_code=403, detail={"code": "account_locked", "message": "Per sicurezza questo account è bloccato: chiedi un link di accesso all'amministratore."})
        if admin_only and user.get("role") not in ("admin", "superadmin"):
            self.record("login_blocked", user, {"reason": "non admin"}, ok=False)
            raise HTTPException(status_code=403, detail="Accesso riservato agli amministratori")
        if self.mfa_enabled(user):
            if not otp:
                raise HTTPException(status_code=401, detail={"code": "otp_required", "message": "Inserisci il codice dell'app di autenticazione"})
            if not self.verify_second_factor(user, otp):
                self.note_failure(email, "codice 2FA", user)
                raise HTTPException(status_code=401, detail={"code": "otp_invalid", "message": "Codice non valido"})
        self.clear_failures(email)
        self.users.update_one({"id": user["id"]}, {"$set": {"last_login_at": now().isoformat(), "last_login_ip": current_ip.get() or None}})
        self.record("login_success", user, {"admin_panel": admin_only, "second_factor": self.mfa_enabled(user)})
        return user

    def _check_password(self, user: dict, password: str) -> bool:
        try:
            return self.bcrypt.checkpw(str(password or "").encode(), str(user.get("password") or "").encode())
        except Exception:
            return False

    def mfa_enabled(self, user: dict) -> bool:
        return bool(self.mfa.find_one({"user_id": (user or {}).get("id"), "enabled": True}, {"_id": 1}))

    def verify_second_factor(self, user: dict, code: str) -> bool:
        doc = self.mfa.find_one({"user_id": user["id"], "enabled": True})
        if not doc or not doc.get("secret"):
            return False
        step = totp_match(doc["secret"], code)
        if step is not None:
            # Un codice vale una volta sola: niente riuso nella stessa finestra di 30 secondi.
            res = self.mfa.update_one(
                {"user_id": user["id"], "$or": [{"last_step": {"$lt": step}}, {"last_step": {"$exists": False}}]},
                {"$set": {"last_step": step}},
            )
            return res.modified_count == 1
        hashed = hash_code(code)
        res = self.mfa.update_one({"user_id": user["id"], "recovery": hashed}, {"$pull": {"recovery": hashed}})
        if res.modified_count == 1:
            self.record("recovery_code_used", user)
            return True
        return False

    # -- sessioni
    def revoke_sessions(self, user: dict, reason: str) -> int:
        updated = self.users.find_one_and_update(
            {"id": user["id"]}, {"$inc": {"session_version": 1}, "$set": {"sessions_revoked_at": now().isoformat()}},
            projection={"session_version": 1}, return_document=True,
        )
        self.record("sessions_revoked", user, {"reason": reason})
        return int((updated or {}).get("session_version") or 0)

    # -- avvio: mette in sicurezza gli account amministrativi
    def harden_admin_accounts(self, base_url: str, create_access_link) -> dict:
        report = {"locked": [], "revoked": 0, "recovery_links": 0}
        admins = list(self.users.find({"role": {"$in": ["admin", "superadmin"]}}, {"_id": 0}))
        for user in admins:
            if user.get("default_password_checked"):
                continue
            if uses_leaked_password(user.get("password"), self.bcrypt):
                self.users.update_one({"id": user["id"]}, {
                    "$set": {"login_locked": {"reason": "default_password", "at": now().isoformat()}, "must_reset_password": True},
                    "$inc": {"session_version": 1},
                })
                self.record("account_locked", user, {"reason": "password predefinita pubblicata nel repository"})
                report["locked"].append(user.get("email"))
            self.users.update_one({"id": user["id"]}, {"$set": {"default_password_checked": True}})

        # Una volta sola: tutte le sessioni admin aperte prima di questa versione vengono chiuse,
        # perché per mesi chiunque poteva entrare con la password predefinita.
        if not self.migrations.find_one({"_id": "2026-12-revoke-admin-sessions"}):
            for user in admins:
                self.users.update_one({"id": user["id"]}, {"$inc": {"session_version": 1}})
                self.record("sessions_revoked", user, {"reason": "messa in sicurezza degli account amministrativi"})
            report["revoked"] = len(admins)
            self.migrations.insert_one({"_id": "2026-12-revoke-admin-sessions", "at": now()})

        # Nessun superadmin utilizzabile: link di recupero monouso per gli account bloccati,
        # scritto solo nel registro del server (Render), letto da chi gestisce il backend.
        usable = self.users.count_documents({"role": "superadmin", "banned": {"$ne": True}, "login_locked": {"$exists": False}})
        if usable == 0:
            for user in self.users.find({"role": "superadmin", "login_locked": {"$exists": True}}, {"_id": 0}):
                url = create_access_link(user, reason="recupero superadmin", hours=48, created_by=None)
                logger.warning("SICUREZZA: link di recupero per %s (valido 48 ore, monouso): %s", user.get("email"), url)
                report["recovery_links"] += 1
        return report
