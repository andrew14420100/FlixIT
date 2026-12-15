"""Endpoint della sicurezza degli account (vedi services/security.py)."""
from __future__ import annotations

from datetime import timedelta
from typing import Optional

import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from services.security import (
    current_actor, current_ip, current_ua, client_ip, hash_code, iso, new_recovery_codes,
    new_totp_secret, now, otpauth_uri, qr_svg, totp_match,
)


class PasswordIn(BaseModel):
    password: str = Field(max_length=200)


class CodeIn(BaseModel):
    code: str = Field(max_length=20)


class DisableIn(BaseModel):
    password: str = Field(max_length=200)
    code: str = Field(max_length=20)


class SettingsIn(BaseModel):
    require_admin_2fa: bool


def register_security_api(app, core, security):
    users = core.db["users"]

    @app.middleware("http")
    async def security_context(request: Request, call_next):
        # IP, browser e (se c'è un token valido) chi sta agendo: letti dal registro di sicurezza
        # e dal registro attività admin. La validità piena del token la controlla l'endpoint.
        current_ip.set(client_ip(request))
        current_ua.set(request.headers.get("user-agent", "")[:200])
        actor = None
        auth = request.headers.get("authorization", "")
        if auth.startswith("Bearer "):
            try:
                payload = jwt.decode(auth[7:], core.JWT_SECRET, algorithms=[core.JWT_ALGORITHM])
                actor = {"id": payload.get("user_id"), "email": payload.get("email")}
            except Exception:
                actor = None
        current_actor.set(actor)
        return await call_next(request)

    def full_user(user: dict) -> dict:
        return users.find_one({"id": user["id"]}) or {}

    def check_password(user: dict, password: str):
        if not security._check_password(full_user(user), password):
            security.note_failure(user.get("email"), "password errata (impostazioni sicurezza)", user)
            raise HTTPException(status_code=401, detail="Password non corretta")

    router = APIRouter()

    # ---------------------------------------------------- il proprio account
    @router.get("/api/auth/security")
    def my_security(user=Depends(core.get_current_user)):
        doc = security.mfa.find_one({"user_id": user["id"]}) or {}
        return {
            "mfa_enabled": bool(doc.get("enabled")),
            "recovery_codes_left": len(doc.get("recovery") or []) if doc.get("enabled") else 0,
            "required": user.get("role") in ("admin", "superadmin") and security.get_settings()["require_admin_2fa"],
            "last_login_at": user.get("last_login_at"),
            "sessions_revoked_at": user.get("sessions_revoked_at"),
        }

    @router.post("/api/auth/2fa/setup")
    def mfa_setup(data: PasswordIn, user=Depends(core.get_current_user)):
        check_password(user, data.password)
        if security.mfa_enabled(user):
            raise HTTPException(status_code=409, detail="La verifica in due passaggi è già attiva")
        secret = new_totp_secret()
        security.mfa.update_one({"user_id": user["id"]}, {"$set": {"pending_secret": secret, "pending_at": now()}, "$setOnInsert": {"enabled": False}}, upsert=True)
        uri = otpauth_uri(secret, user.get("email") or "")
        return {"secret": secret, "otpauth": uri, "qr_svg": qr_svg(uri)}

    @router.post("/api/auth/2fa/enable")
    def mfa_enable(data: CodeIn, user=Depends(core.get_current_user)):
        doc = security.mfa.find_one({"user_id": user["id"]}) or {}
        secret = doc.get("pending_secret")
        if not secret or (doc.get("pending_at") and now() - security_aware(doc["pending_at"]) > timedelta(minutes=30)):
            raise HTTPException(status_code=400, detail="Configurazione scaduta: ricomincia")
        step = totp_match(secret, data.code)
        if step is None:
            raise HTTPException(status_code=400, detail="Codice non valido: controlla l'ora del telefono e riprova")
        codes = new_recovery_codes()
        security.mfa.update_one({"user_id": user["id"]}, {
            "$set": {"enabled": True, "secret": secret, "last_step": step, "recovery": [hash_code(c) for c in codes], "enabled_at": now()},
            "$unset": {"pending_secret": "", "pending_at": ""},
        })
        users.update_one({"id": user["id"]}, {"$set": {"mfa_enabled": True}})
        security.record("mfa_enabled", user)
        new_version = security.revoke_sessions(user, "verifica in due passaggi attivata")
        fresh = users.find_one({"id": user["id"]}, {"_id": 0})
        fresh["session_version"] = new_version
        return {"ok": True, "recovery_codes": codes, "token": core.issue_user_token(fresh)}

    @router.post("/api/auth/2fa/disable")
    def mfa_disable(data: DisableIn, user=Depends(core.get_current_user)):
        check_password(user, data.password)
        if user.get("role") in ("admin", "superadmin") and security.get_settings()["require_admin_2fa"]:
            raise HTTPException(status_code=400, detail="Per gli amministratori la verifica in due passaggi è obbligatoria")
        if not security.verify_second_factor(full_user(user), data.code):
            raise HTTPException(status_code=400, detail="Codice non valido")
        security.mfa.delete_one({"user_id": user["id"]})
        users.update_one({"id": user["id"]}, {"$set": {"mfa_enabled": False}})
        security.record("mfa_disabled", user)
        return {"ok": True}

    @router.post("/api/auth/2fa/recovery-codes")
    def mfa_new_codes(data: CodeIn, user=Depends(core.get_current_user)):
        if not security.verify_second_factor(full_user(user), data.code):
            raise HTTPException(status_code=400, detail="Codice non valido")
        codes = new_recovery_codes()
        security.mfa.update_one({"user_id": user["id"]}, {"$set": {"recovery": [hash_code(c) for c in codes]}})
        security.record("recovery_codes_regenerated", user)
        return {"recovery_codes": codes}

    @router.post("/api/auth/logout-all")
    def logout_all(request: Request, user=Depends(core.get_current_user)):
        version = security.revoke_sessions(user, "esci da tutti i dispositivi")
        fresh = users.find_one({"id": user["id"]}, {"_id": 0})
        fresh["session_version"] = version
        # Registro dispositivi allineato: resta solo il dispositivo corrente.
        from services import devices as device_rules
        current_id = request.headers.get("x-flixit-device-id")
        keep = device_rules.hash_device_id(current_id.strip()) if device_rules.valid_device_id(current_id) else None
        query = {"user_id": user["id"]}
        if keep:
            query["device_hash"] = {"$ne": keep}
        core.db["user_devices"].delete_many(query)
        device_hash = core.register_login_device(request, fresh)
        return {"ok": True, "token": core.issue_user_token(fresh, device_hash)}

    # ---------------------------------------------------- amministrazione
    def _event(e: dict) -> dict:
        e = dict(e)
        e.pop("_id", None)
        e["at"] = iso(e.get("at"))
        return e

    @router.get("/api/admin/security/events")
    def events(type: Optional[str] = None, email: Optional[str] = None, limit: int = Query(100, ge=1, le=500),
               admin=Depends(core.get_current_admin)):
        q = {}
        if type:
            q["type"] = type
        if email:
            q["email"] = email.strip().lower()
        return {"items": [_event(e) for e in security.events.find(q).sort("at", -1).limit(limit)]}

    @router.get("/api/admin/security/summary")
    def summary(admin=Depends(core.get_current_admin)):
        day, week = now() - timedelta(days=1), now() - timedelta(days=7)
        admins = list(users.find({"role": {"$in": ["admin", "superadmin"]}}, {"_id": 0, "id": 1, "email": 1, "role": 1, "login_locked": 1}))
        return {
            "failed_logins_24h": security.events.count_documents({"type": "login_failed", "at": {"$gte": day}}),
            "failed_logins_7d": security.events.count_documents({"type": "login_failed", "at": {"$gte": week}}),
            "throttled_7d": security.events.count_documents({"type": "login_throttled", "at": {"$gte": week}}),
            "admin_logins_7d": security.events.count_documents({"type": "login_success", "details.admin_panel": True, "at": {"$gte": week}}),
            "admins": len(admins),
            "admins_without_2fa": [a["email"] for a in admins if not security.mfa_enabled(a)],
            "locked_accounts": [a["email"] for a in admins if a.get("login_locked")],
            "settings": security.get_settings(),
        }

    @router.get("/api/admin/security/settings")
    def get_settings(admin=Depends(core.get_current_admin)):
        return security.get_settings()

    @router.put("/api/admin/security/settings")
    def put_settings(data: SettingsIn, admin=Depends(core.get_current_admin)):
        # Admin e superadmin hanno gli stessi poteri, sicurezza inclusa.
        out = security.set_settings(require_admin_2fa=data.require_admin_2fa)
        security.record("security_settings_changed", admin, out)
        return out

    @router.post("/api/admin/users/{user_id}/revoke-sessions")
    def revoke_user(user_id: str, admin=Depends(core.get_current_admin)):
        target = users.find_one({"id": user_id}, {"_id": 0, "password": 0})
        if not target:
            raise HTTPException(status_code=404, detail="Utente non trovato")
        security.revoke_sessions(target, f"chiuse da {admin.get('email')}")
        return {"ok": True}

    @router.post("/api/admin/users/{user_id}/mfa-reset")
    def reset_mfa(user_id: str, admin=Depends(core.get_current_admin)):
        # Telefono perso: un amministratore toglie la verifica in due
        # passaggi e chiude le sessioni. Solo l'account superadmin del
        # proprietario resta protetto dagli admin.
        target = users.find_one({"id": user_id}, {"_id": 0, "password": 0})
        if not target:
            raise HTTPException(status_code=404, detail="Utente non trovato")
        if target.get("role") == "superadmin" and admin.get("role") != "superadmin":
            raise HTTPException(status_code=403, detail="Solo il superadmin")
        security.mfa.delete_one({"user_id": user_id})
        users.update_one({"id": user_id}, {"$set": {"mfa_enabled": False}})
        security.revoke_sessions(target, "verifica in due passaggi azzerata da un amministratore")
        security.record("mfa_reset", target)
        return {"ok": True}

    app.include_router(router)


def security_aware(value):
    from services.security import aware

    return aware(value)
