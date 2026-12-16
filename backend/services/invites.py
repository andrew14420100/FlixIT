"""
Inviti monouso e link di accesso.

- «Invito»: crea un nuovo account (utente o amministratore). Sostituisce il vecchio «primo
  accesso con la sola email», che dava una sessione a chiunque conoscesse l'indirizzo.
- «Link di accesso»: per un account esistente (password dimenticata, account bloccato).
  Chi lo apre sceglie una nuova password; tutte le sessioni precedenti vengono chiuse.

Il token compare una sola volta, nella risposta a chi lo crea: nel database c'è solo il suo
hash SHA-256. Ogni link scade, si può revocare e vale una volta sola (consumo atomico).
"""
from __future__ import annotations

import secrets
import uuid
from datetime import timedelta
from typing import Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field
from pymongo import ReturnDocument

from services.security import aware, hash_token, iso, now, password_problem

DEFAULT_DAYS = 7
MAX_DAYS = 30


class InviteIn(BaseModel):
    email: EmailStr
    name: str = Field(default="", max_length=80)
    role: str = Field(default="user", pattern="^(user|admin)$")
    admin_role_id: Optional[str] = None
    plan_id: Optional[str] = None
    days: int = Field(default=DEFAULT_DAYS, ge=1, le=MAX_DAYS)


class ManualUserIn(BaseModel):  # vecchio formato del pannello, ancora accettato
    name: str = Field(min_length=1, max_length=80)
    email: EmailStr
    plan_id: Optional[str] = None


class AcceptIn(BaseModel):
    password: str = Field(max_length=200)
    name: str = Field(default="", max_length=80)


def _public(inv: dict) -> dict:
    status = "attivo"
    if inv.get("used_at"):
        status = "usato"
    elif inv.get("revoked_at"):
        status = "revocato"
    elif inv.get("expires_at") and aware(inv["expires_at"]) <= now():
        status = "scaduto"
    return {
        "id": inv["id"], "kind": inv.get("kind"), "email": inv.get("email"), "name": inv.get("name"),
        "role": inv.get("role"), "admin_role_id": inv.get("admin_role_id"), "plan_id": inv.get("plan_id"),
        "status": status, "created_at": iso(inv.get("created_at")), "expires_at": iso(inv.get("expires_at")),
        "used_at": iso(inv.get("used_at")), "revoked_at": iso(inv.get("revoked_at")),
        "created_by": inv.get("created_by_email"), "reason": inv.get("reason"),
    }


def register_invites(app, core, security, site_url: str):
    db = core.db
    users = db["users"]
    plans = db["premium_plans"]
    invites = db["invites"]
    try:
        invites.create_index("token_hash", unique=True)
        invites.create_index([("email", 1), ("created_at", -1)])
    except Exception:
        pass

    def link_for(token: str) -> str:
        return f"{site_url.rstrip('/')}/invito/{token}"

    def _insert(doc: dict) -> str:
        token = secrets.token_urlsafe(32)
        doc.update({"id": str(uuid.uuid4()), "token_hash": hash_token(token), "created_at": now(), "used_at": None, "revoked_at": None})
        invites.insert_one(doc)
        return token

    def create_access_link(user: dict, *, reason: str, hours: int = 72, created_by: Optional[dict] = None) -> str:
        # Un solo link di accesso valido per account: i precedenti non ancora usati vengono revocati.
        invites.update_many({"kind": "access", "user_id": user["id"], "used_at": None, "revoked_at": None},
                            {"$set": {"revoked_at": now(), "revoked_reason": "sostituito"}})
        token = _insert({
            "kind": "access", "user_id": user["id"], "email": user.get("email"), "name": user.get("name"), "role": user.get("role"),
            "reason": reason, "expires_at": now() + timedelta(hours=hours),
            "created_by_id": (created_by or {}).get("id"), "created_by_email": (created_by or {}).get("email"),
        })
        security.record("access_link_created", user, {"reason": reason, "hours": hours})
        return link_for(token)

    def _create_invite(data: InviteIn, admin: dict) -> dict:
        email = str(data.email).strip().lower()
        if users.find_one({"email": email}):
            raise HTTPException(status_code=409, detail="Esiste già un account con questa email: usa «Link di accesso» dalla sua scheda")
        if data.role == "admin":
            # Solo superadmin e amministratore completo invitano amministratori;
            # editor/supporto/lettura no (authorize blocca già chi non ha users_create).
            rid = admin.get("admin_role_id")
            full = admin.get("role") == "superadmin" or (admin.get("role") == "admin" and (not rid or rid == "completo"))
            if not full:
                # Ruolo personalizzato con tutti i permessi = amministratore completo.
                role = db["admin_roles"].find_one({"id": rid}, {"_id": 0, "permissions": 1}) if rid else None
                perms = (role or {}).get("permissions") or {}
                full = admin.get("role") == "admin" and bool(perms) and all(perms.values())
            if not full:
                raise HTTPException(status_code=403, detail="Il tuo ruolo non comprende questa azione")
            # Senza ruolo esplicito l'admin nominato è «completo», come il superadmin.
            if not data.admin_role_id:
                data.admin_role_id = "completo"
            if not db["admin_roles"].find_one({"id": data.admin_role_id}):
                raise HTTPException(status_code=400, detail="Ruolo dell'amministratore non valido")
        if data.plan_id and not plans.find_one({"id": data.plan_id, "active": True}):
            raise HTTPException(status_code=404, detail="Piano Premium non trovato o non attivo")
        # Un solo invito attivo per email.
        invites.update_many({"kind": "invite", "email": email, "used_at": None, "revoked_at": None},
                            {"$set": {"revoked_at": now(), "revoked_reason": "sostituito"}})
        token = _insert({
            "kind": "invite", "email": email, "name": str(data.name or "").strip(), "role": data.role,
            "admin_role_id": data.admin_role_id if data.role == "admin" else None, "plan_id": data.plan_id,
            "expires_at": now() + timedelta(days=data.days),
            "created_by_id": admin.get("id"), "created_by_email": admin.get("email"),
        })
        inv = invites.find_one({"token_hash": hash_token(token)}, {"_id": 0})
        security.record("invite_created", None, {"invite_id": inv["id"], "role": data.role, "days": data.days}, email=email)
        return {"ok": True, "invite": _public(inv), "url": link_for(token)}

    def _valid(token: str) -> dict:
        inv = invites.find_one({"token_hash": hash_token(token)}, {"_id": 0})
        if not inv or inv.get("revoked_at") or inv.get("used_at"):
            raise HTTPException(status_code=410, detail="Questo link non è più valido. Chiedine uno nuovo.")
        expires = aware(inv.get("expires_at"))
        if not expires or expires <= now():
            raise HTTPException(status_code=410, detail="Questo link è scaduto. Chiedine uno nuovo.")
        return inv

    router = APIRouter()

    @router.post("/api/admin/invites")
    def create_invite(data: InviteIn, admin=Depends(core.get_current_admin)):
        return _create_invite(data, admin)

    # Compatibilità con il pannello precedente: «Crea utente» ora genera un invito.
    @router.post("/api/admin/users/manual-create")
    def manual_create(data: ManualUserIn, admin=Depends(core.get_current_admin)):
        out = _create_invite(InviteIn(email=data.email, name=data.name, plan_id=data.plan_id), admin)
        out["first_access_pending"] = False
        return out

    @router.get("/api/admin/invites")
    def list_invites(admin=Depends(core.get_current_admin)):
        rows = invites.find({}, {"_id": 0, "token_hash": 0}).sort("created_at", -1).limit(200)
        return {"items": [_public(r) for r in rows]}

    @router.delete("/api/admin/invites/{invite_id}")
    def revoke_invite(invite_id: str, admin=Depends(core.get_current_admin)):
        inv = invites.find_one({"id": invite_id}, {"_id": 0})
        if not inv:
            raise HTTPException(status_code=404, detail="Invito non trovato")
        res = invites.update_one({"id": invite_id, "used_at": None, "revoked_at": None},
                                 {"$set": {"revoked_at": now(), "revoked_by_id": admin.get("id"), "revoked_by_email": admin.get("email")}})
        if res.modified_count:
            security.record("invite_revoked", None, {"invite_id": invite_id}, email=inv.get("email"))
        return {"ok": True, "invite": _public(invites.find_one({"id": invite_id}, {"_id": 0}))}

    @router.post("/api/admin/users/{user_id}/access-link")
    def access_link(user_id: str, admin=Depends(core.get_current_admin)):
        target = users.find_one({"id": user_id}, {"_id": 0, "password": 0})
        if not target:
            raise HTTPException(status_code=404, detail="Utente non trovato")
        # Unico limite del proprietario: niente link di accesso per un
        # account superadmin da parte di un admin.
        if target.get("role") == "superadmin" and admin.get("role") != "superadmin":
            raise HTTPException(status_code=403, detail="Solo il superadmin")
        url = create_access_link(target, reason="richiesto dall'amministratore", created_by=admin)
        return {"ok": True, "url": url, "expires_in_hours": 72}

    @router.get("/api/auth/invite/{token}")
    def invite_info(token: str):
        security.check_rate("")
        try:
            inv = _valid(token)
        except HTTPException:
            security.note_failure("", "link non valido")
            raise
        return {"kind": inv["kind"], "email": inv.get("email"), "name": inv.get("name"), "role": inv.get("role"), "expires_at": iso(inv.get("expires_at"))}

    @router.post("/api/auth/invite/{token}/accept")
    def accept(token: str, data: AcceptIn, request: Request):
        security.check_rate("")
        problem = password_problem(data.password)
        if problem:
            raise HTTPException(status_code=400, detail=problem)
        try:
            inv = _valid(token)
        except HTTPException:
            security.note_failure("", "link non valido")
            raise
        # Limite dispositivi: controllato PRIMA di consumare il link, così un
        # blocco non brucia un link di accesso monouso.
        if inv["kind"] == "access":
            existing_user = users.find_one({"id": inv["user_id"]}, {"_id": 0})
            if existing_user:
                from services import devices as device_rules
                try:
                    device_rules.check_device_allowed(
                        core.db, existing_user, request.headers.get("x-flixit-device-id"))
                except device_rules.DeviceLimitReached as exc:
                    raise HTTPException(status_code=403, detail=exc.detail())
        # Consumo atomico: due richieste simultanee non possono usare lo stesso link.
        claimed = invites.find_one_and_update(
            {"id": inv["id"], "used_at": None, "revoked_at": None, "expires_at": {"$gt": now()}},
            {"$set": {"used_at": now()}}, return_document=ReturnDocument.AFTER,
        )
        if not claimed:
            raise HTTPException(status_code=410, detail="Questo link non è più valido. Chiedine uno nuovo.")
        hashed = core.bcrypt.hashpw(data.password.encode(), core.bcrypt.gensalt()).decode()
        ts = now().isoformat()
        if inv["kind"] == "access":
            user = users.find_one({"id": inv["user_id"]}, {"_id": 0})
            if not user:
                raise HTTPException(status_code=410, detail="Account non più esistente")
            users.update_one({"id": user["id"]}, {
                "$set": {"password": hashed, "must_reset_password": False, "password_changed_at": ts, "updatedAt": ts,
                         "first_access_pending": False, "default_password_checked": True},
                "$unset": {"login_locked": ""}, "$inc": {"session_version": 1},
            })
            security.record("password_reset_by_link", user, {"invite_id": inv["id"]})
        else:
            if users.find_one({"email": inv["email"]}):
                raise HTTPException(status_code=409, detail="Esiste già un account con questa email")
            premium = {"active": False, "expiresAt": None, "source": "invite"}
            plan = plans.find_one({"id": inv.get("plan_id"), "active": True}, {"_id": 0}) if inv.get("plan_id") else None
            if plan:
                days = plan.get("duration_days")
                premium = {"active": True, "expiresAt": (now() + timedelta(days=max(1, int(days)))).isoformat() if days else None,
                           "plan_id": plan.get("id"), "plan_name": plan.get("name"), "source": "invite", "activated_at": ts}
            user = {
                "id": str(uuid.uuid4()), "email": inv["email"], "password": hashed,
                "name": core.sanitize_string(data.name or inv.get("name") or "") or inv["email"].split("@")[0],
                "profileImage": None, "role": inv.get("role") or "user", "banned": False, "must_reset_password": False,
                "created_by_admin": True, "invite_id": inv["id"], "premium": premium, "session_version": 0,
                "default_password_checked": True, "createdAt": ts, "updatedAt": ts,
            }
            if user["role"] == "admin":
                user["admin_role_id"] = inv.get("admin_role_id")
            users.insert_one(dict(user))
            security.record("invite_accepted", user, {"invite_id": inv["id"], "role": user["role"]})
        fresh = users.find_one({"id": user["id"]}, {"_id": 0})
        return {"token": core.issue_user_token(fresh, core.register_login_device(request, fresh)),
                "user": core.public_user(fresh)}

    # Il vecchio primo accesso con la sola email è chiuso: risponde sempre «non idoneo».
    @router.post("/api/auth/first-access")
    def first_access_closed(data: dict = None):
        return {"eligible": False}

    @router.post("/api/auth/first-access-complete")
    def first_access_complete(user=Depends(core.get_current_user)):
        return {"ok": True}

    app.include_router(router)
    return create_access_link
