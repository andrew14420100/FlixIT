"""
Ruoli e permessi del pannello di amministrazione.

- Il superadmin (proprietario) può tutto.
- L'amministratore nominato con ruolo «completo» (o senza ruolo storico, migrato a
  «completo») vede e usa tutte le sezioni e funzioni come il superadmin. Restano
  riservate al proprietario solo le azioni sul suo account superadmin e la promozione
  a superadmin.
- Gli altri ruoli amministrativi (es. «redazione»/editor, «supporto», «lettura» e ruoli
  personalizzati) sono limitati dai permessi granulari del ruolo: non vedono né usano
  le sezioni riservate, inclusi Utenti e Team.
- Il controllo è uno solo, dentro l'autenticazione admin (server_core.require_role): ogni rotta
  /api/admin/... è legata a un permesso; una rotta non prevista qui è riservata a
  superadmin e amministratore completo.
"""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

PERMISSION_GROUPS = [
    {"id": "users", "label": "Utenti", "items": [
        ("users_view", "Vedere gli utenti"),
        ("users_create", "Invitare nuovi utenti"),
        ("users_edit", "Sospendere o riattivare utenti"),
        ("users_reset_password", "Creare link di accesso e chiudere le sessioni"),
        ("users_assign_plan", "Assegnare o togliere piani Premium"),
        ("users_delete", "Eliminare utenti"),
    ]},
    {"id": "premium", "label": "Premium e pagamenti", "items": [
        ("plans_view", "Vedere piani e pagine Premium"),
        ("plans_manage", "Modificare piani e pagine Premium"),
        ("payments_view", "Vedere i pagamenti"),
        ("refunds_manage", "Eseguire rimborsi"),
    ]},
    {"id": "content", "label": "Catalogo e home", "items": [
        ("catalog_view", "Vedere catalogo, trailer, uscite e Top 10"),
        ("catalog_edit", "Modificare catalogo, trailer, uscite e Top 10"),
        ("home_view", "Vedere hero, sezioni e menu"),
        ("home_edit", "Modificare hero, sezioni e menu"),
    ]},
    {"id": "community", "label": "Assistenza e comunicazione", "items": [
        ("tickets_view", "Leggere le richieste di assistenza"),
        ("tickets_reply", "Rispondere e chiudere le richieste"),
        ("title_requests_view", "Vedere le richieste di titoli"),
        ("title_requests_manage", "Gestire le richieste di titoli"),
        ("notifications_send", "Inviare notifiche agli utenti"),
        ("telegram_view", "Vedere canale e bot Telegram"),
        ("telegram_manage", "Pubblicare e configurare Telegram"),
    ]},
    {"id": "ads", "label": "Pubblicità", "items": [
        ("ads_view", "Vedere le campagne"),
        ("ads_create", "Creare campagne"),
        ("ads_edit", "Modificare campagne"),
        ("ads_delete", "Eliminare campagne"),
    ]},
    {"id": "system", "label": "Sistema", "items": [
        ("settings_view", "Vedere le impostazioni tecniche"),
        ("settings_edit", "Modificare le impostazioni tecniche"),
        ("logs_view", "Vedere il registro attività"),
        ("security_view", "Vedere il registro di sicurezza"),
    ]},
]
ALL_PERMISSIONS: List[str] = [key for group in PERMISSION_GROUPS for key, _ in group["items"]]

BUILTIN_ROLES = [
    {"id": "completo", "name": "Amministratore completo", "description": "Tutti i permessi: stessi poteri del superadmin, salvo l'account proprietario.",
     "permissions": {k: True for k in ALL_PERMISSIONS}},
    {"id": "redazione", "name": "Redazione contenuti", "description": "Catalogo, home, uscite, Top 10 e Telegram.",
     "permissions": {k: True for k in ("catalog_view", "catalog_edit", "home_view", "home_edit", "telegram_view", "telegram_manage", "logs_view", "title_requests_view", "title_requests_manage")}},
    {"id": "supporto", "name": "Assistenza utenti", "description": "Utenti, richieste di assistenza e notifiche.",
     "permissions": {k: True for k in ("users_view", "users_create", "users_edit", "users_reset_password", "tickets_view", "tickets_reply", "title_requests_view", "title_requests_manage", "notifications_send", "payments_view", "plans_view")}},
    {"id": "lettura", "name": "Sola lettura", "description": "Vede tutto, non modifica nulla.",
     "permissions": {k: True for k in ALL_PERMISSIONS if k.endswith("_view")}},
]

# Rotte che ogni amministratore può usare (il proprio profilo, il cruscotto).
ALWAYS = ("/api/admin/me", "/api/admin/permissions/me", "/api/admin/overview", "/api/admin/stats", "/api/admin/visits")

# (prefisso, permesso per leggere, permesso per modificare). Il primo che corrisponde vince.
ROUTES = [
    ("/api/admin/invites", "users_view", "users_create"),
    ("/api/admin/plans", "plans_view", "plans_manage"),
    ("/api/admin/premium-pages", "plans_view", "plans_manage"),
    ("/api/admin/payments", "payments_view", "refunds_manage"),
    # Impostazioni crypto: chi vede i pagamenti può leggerle, ma link e
    # indirizzo di destinazione li cambia solo superadmin/admin completo.
    ("/api/admin/crypto-payment", "payments_view", "__admin__"),
    ("/api/admin/ads", "ads_view", None),  # modifiche: vedi _ads
    ("/api/admin/contents", "catalog_view", "catalog_edit"),
    ("/api/admin/import-from-tmdb", "catalog_edit", "catalog_edit"),
    ("/api/admin/cleanup", "catalog_edit", "catalog_edit"),
    ("/api/admin/trailers", "catalog_view", "catalog_edit"),
    ("/api/admin/artwork", "catalog_view", "catalog_edit"),
    ("/api/admin/coming-soon", "catalog_view", "catalog_edit"),
    ("/api/admin/coming-streaming", "catalog_view", "catalog_edit"),
    ("/api/admin/top10", "catalog_view", "catalog_edit"),
    ("/api/admin/studio", "catalog_view", "catalog_edit"),
    ("/api/admin/watch-videos", "catalog_view", "catalog_edit"),  # Video Guarda: anche admin
    ("/api/admin/torrent/settings", "settings_view", "settings_edit"),
    ("/api/admin/torrent", "catalog_view", "catalog_edit"),  # fonti, feed e import Bunny (Studio)
    ("/api/admin/tv", "catalog_view", "catalog_edit"),  # marker intro/recap episodi (Studio)
    ("/api/admin/tmdb", "catalog_view", "catalog_view"),
    ("/api/admin/hero", "home_view", "home_edit"),
    ("/api/admin/sections", "home_view", "home_edit"),
    ("/api/admin/available-sections", "home_view", "home_edit"),
    ("/api/admin/menu", "home_view", "home_edit"),
    ("/api/admin/tickets", "tickets_view", "tickets_reply"),
    ("/api/admin/title-requests", "title_requests_view", "title_requests_manage"),
    ("/api/admin/notifications", "notifications_send", "notifications_send"),
    ("/api/admin/telegram", "telegram_view", "telegram_manage"),
    ("/api/admin/settings", "settings_view", "settings_edit"),
    ("/api/admin/logs", "logs_view", "logs_view"),
    ("/api/admin/security/events", "security_view", "__admin__"),
    ("/api/admin/security/summary", "security_view", "__admin__"),
]

USER_ROUTE = re.compile(r"^/api/admin/users(?:/([^/]+))?(/.*)?$")


def _now():
    return datetime.now(timezone.utc).isoformat()


def required_permission(path: str, method: str) -> Optional[str]:
    """Permesso richiesto per una rotta admin; None = libera per ogni admin;
    "__admin__" = solo superadmin/amministratore completo (anche rotte non previste)."""
    path = str(path or "").rstrip("/") or "/"
    method = str(method or "GET").upper()
    reading = method in ("GET", "HEAD", "OPTIONS")
    if path in ALWAYS or path.startswith("/api/admin/security/me"):
        return None
    m = USER_ROUTE.match(path)
    if m:
        first, rest = m.group(1), m.group(2) or ""
        if reading:
            return "payments_view" if "/payments" in rest else "users_view"
        if first == "manual-create":
            return "users_create"
        if rest.startswith("/premium"):
            return "users_assign_plan"
        if rest.startswith("/payments"):
            return "refunds_manage"
        if rest in ("/status",):
            return "users_edit"
        if rest in ("/force-reset", "/access-link", "/revoke-sessions"):
            return "users_reset_password"
        if rest == "" and method == "DELETE":
            return "users_delete"
        return "__admin__"  # cambio di ruolo/email (PATCH), 2FA altrui e il resto
    if path.startswith("/api/admin/payments/") and path.endswith("/crypto-manual-verify"):
        return "__admin__"
    if path.startswith("/api/admin/ads"):
        if reading:
            return "ads_view"
        if method == "DELETE":
            return "ads_delete"
        return "ads_create" if (method == "POST" and path == "/api/admin/ads") else "ads_edit"
    for prefix, view, edit in ROUTES:
        if path == prefix or path.startswith(prefix + "/"):
            return view if reading else edit
    return "__admin__"


class RoleIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    description: str = Field(default="", max_length=200)
    permissions: Dict[str, bool] = Field(default_factory=dict)


class AssignIn(BaseModel):
    admin_role_id: str


class UserStatusIn(BaseModel):
    banned: bool
    ban_reason: str = ""


def register_admin_permissions(app, core, security):
    db = core.db
    users = db["users"]
    roles = db["admin_roles"]
    try:
        roles.create_index("id", unique=True)
    except Exception:
        pass
    for builtin in BUILTIN_ROLES:
        if not roles.find_one({"id": builtin["id"]}):
            roles.insert_one({**builtin, "permissions": {k: bool(builtin["permissions"].get(k)) for k in ALL_PERMISSIONS},
                              "builtin": True, "created_at": _now(), "updated_at": _now()})

    # Gli amministratori che c'erano prima dei ruoli avevano, nei fatti, accesso completo:
    # lo mantengono finché il superadmin non sceglie diversamente.
    for row in users.find({"role": "admin", "admin_role_id": {"$exists": False}}, {"_id": 0, "id": 1, "email": 1}):
        users.update_one({"id": row["id"]}, {"$set": {"admin_role_id": "completo"}, "$unset": {"admin_permissions": ""}})
        security.record("admin_role_assigned", row, {"role": "completo", "reason": "migrazione ai ruoli"})

    def role_of(user: dict) -> Optional[dict]:
        rid = (user or {}).get("admin_role_id")
        return roles.find_one({"id": rid}, {"_id": 0}) if rid else None

    def effective(user: dict) -> Dict[str, bool]:
        """Permessi effettivi: superadmin e amministratore completo (ruolo
        «completo» o nessun ruolo storico) hanno tutto; gli altri ruoli
        amministrativi, editor incluso, solo i permessi del loro ruolo."""
        role_name = (user or {}).get("role")
        if role_name == "superadmin":
            return {k: True for k in ALL_PERMISSIONS}
        if role_name != "admin":
            return {k: False for k in ALL_PERMISSIONS}
        rid = (user or {}).get("admin_role_id")
        if not rid or rid == "completo":
            return {k: True for k in ALL_PERMISSIONS}
        role = role_of(user)
        perms = (role or {}).get("permissions") or {}
        return {k: bool(perms.get(k)) for k in ALL_PERMISSIONS}

    def is_full_admin(user: dict) -> bool:
        return (user or {}).get("role") in ("admin", "superadmin") and all(effective(user).values())

    def authorize(user: dict, path: str, method: str):
        """Chiamata da require_role per ogni richiesta admin.

        Superadmin e amministratore completo possono tutto, salvo che un
        admin non agisce sull'account superadmin del proprietario. Gli altri
        ruoli (editor/redazione inclusi) devono avere il permesso della
        rotta; le rotte "__admin__" sono riservate agli amministratori completi.
        La promozione a superadmin è controllata nell'endpoint, perché il
        ruolo richiesto sta nel corpo della richiesta.
        """
        if user.get("role") not in ("admin", "superadmin"):
            raise HTTPException(status_code=403, detail={"code": "forbidden", "message": "Il tuo ruolo non comprende questa azione"})
        if user.get("role") != "superadmin":
            needed = required_permission(path, method)
            if needed == "__admin__" and not is_full_admin(user):
                raise HTTPException(status_code=403, detail={"code": "forbidden", "message": "Il tuo ruolo non comprende questa azione"})
            if needed not in (None, "__admin__") and not effective(user).get(needed):
                raise HTTPException(status_code=403, detail={"code": "forbidden", "message": "Il tuo ruolo non comprende questa azione"})
            if str(method).upper() in ("GET", "HEAD", "OPTIONS"):
                return
            clean = str(path or "").rstrip("/")
            target_id = None
            m = USER_ROUTE.match(clean)
            if m and m.group(1) and m.group(1) != "manual-create":
                target_id = m.group(1)
            else:
                m = re.match(r"^/api/admin/admins/([^/]+)(?:/.*)?$", clean)
                if m:
                    target_id = m.group(1)
            if target_id:
                target = users.find_one({"id": target_id}, {"_id": 0, "role": 1})
                if target and target.get("role") == "superadmin":
                    raise HTTPException(status_code=403, detail={
                        "code": "owner_only",
                        "message": "Solo il superadmin può agire sull'account superadmin"})

    def groups_payload():
        return [{"id": g["id"], "label": g["label"], "items": [{"key": k, "label": label} for k, label in g["items"]]} for g in PERMISSION_GROUPS]

    def require_admin_full(admin=Depends(core.get_current_admin)):
        # Team e ruoli: solo superadmin e amministratore completo.
        if not is_full_admin(admin):
            raise HTTPException(status_code=403, detail={"code": "forbidden", "message": "Il tuo ruolo non comprende questa azione"})
        return admin

    router = APIRouter()

    @router.get("/api/admin/permissions/me")
    def my_permissions(admin=Depends(core.get_current_admin)):
        role = role_of(admin)
        return {"role": admin.get("role"),
                "is_owner": admin.get("role") == "superadmin",
                "is_full_admin": is_full_admin(admin),
                "admin_role": {"id": role["id"], "name": role["name"]} if role else None,
                "permissions": effective(admin), "groups": groups_payload()}

    @router.get("/api/admin/roles")
    def list_roles(admin=Depends(require_admin_full)):
        items = []
        for r in roles.find({}, {"_id": 0}).sort("name", 1):
            r["admins"] = users.count_documents({"role": "admin", "admin_role_id": r["id"]})
            items.append(r)
        return {"items": items, "groups": groups_payload()}

    def _clean(perms: Dict[str, bool]) -> Dict[str, bool]:
        return {k: bool(perms.get(k)) for k in ALL_PERMISSIONS}

    @router.post("/api/admin/roles")
    def create_role(data: RoleIn, admin=Depends(require_admin_full)):
        doc = {"id": str(uuid.uuid4()), "name": data.name.strip(), "description": data.description.strip(),
               "permissions": _clean(data.permissions), "builtin": False, "created_at": _now(), "updated_at": _now()}
        roles.insert_one(dict(doc))
        security.record("admin_role_created", None, {"role": doc["id"], "name": doc["name"], "permissions": doc["permissions"]})
        return doc

    @router.put("/api/admin/roles/{role_id}")
    def update_role(role_id: str, data: RoleIn, admin=Depends(require_admin_full)):
        if not roles.find_one({"id": role_id}):
            raise HTTPException(status_code=404, detail="Ruolo non trovato")
        update = {"name": data.name.strip(), "description": data.description.strip(), "permissions": _clean(data.permissions), "updated_at": _now()}
        roles.update_one({"id": role_id}, {"$set": update})
        security.record("admin_role_updated", None, {"role": role_id, **update})
        return roles.find_one({"id": role_id}, {"_id": 0})

    @router.delete("/api/admin/roles/{role_id}")
    def delete_role(role_id: str, admin=Depends(require_admin_full)):
        role = roles.find_one({"id": role_id})
        if not role:
            raise HTTPException(status_code=404, detail="Ruolo non trovato")
        if role.get("builtin"):
            raise HTTPException(status_code=400, detail="I ruoli predefiniti si possono modificare ma non eliminare")
        if users.count_documents({"role": "admin", "admin_role_id": role_id}):
            raise HTTPException(status_code=409, detail="Alcuni amministratori hanno ancora questo ruolo")
        roles.delete_one({"id": role_id})
        security.record("admin_role_deleted", None, {"role": role_id, "name": role.get("name")})
        return {"ok": True}

    @router.get("/api/admin/admins")
    def list_admins(admin=Depends(require_admin_full)):
        items = []
        for row in users.find({"role": {"$in": ["admin", "superadmin"]}}, {"_id": 0, "password": 0}).sort("email", 1):
            role = role_of(row)
            items.append({
                "id": row["id"], "email": row.get("email"), "name": row.get("name"), "role": row.get("role"),
                "admin_role": {"id": role["id"], "name": role["name"]} if role else None,
                "mfa_enabled": security.mfa_enabled(row), "banned": bool(row.get("banned")),
                "locked": bool(row.get("login_locked")), "last_login_at": row.get("last_login_at"),
            })
        return {"items": items}

    @router.put("/api/admin/admins/{user_id}/role")
    def assign_role(user_id: str, data: AssignIn, admin=Depends(require_admin_full)):
        target = users.find_one({"id": user_id}, {"_id": 0, "password": 0})
        if not target or target.get("role") not in ("admin", "user"):
            raise HTTPException(status_code=404, detail="Utente non trovato o superadmin")
        if not roles.find_one({"id": data.admin_role_id}):
            raise HTTPException(status_code=404, detail="Ruolo non trovato")
        users.update_one({"id": user_id}, {"$set": {"role": "admin", "admin_role_id": data.admin_role_id, "updatedAt": _now()}})
        security.revoke_sessions(target, "ruolo amministrativo cambiato")
        security.record("admin_role_assigned", target, {"role": data.admin_role_id, "previous_role": target.get("role")})
        return {"ok": True}

    @router.post("/api/admin/admins/{user_id}/demote")
    def demote(user_id: str, admin=Depends(require_admin_full)):
        if user_id == admin.get("id"):
            raise HTTPException(status_code=400, detail="Non puoi toglierti il ruolo di amministratore")
        target = users.find_one({"id": user_id, "role": "admin"}, {"_id": 0, "password": 0})
        if not target:
            raise HTTPException(status_code=404, detail="Amministratore non trovato")
        users.update_one({"id": user_id}, {"$set": {"role": "user", "updatedAt": _now()}, "$unset": {"admin_role_id": ""}})
        security.revoke_sessions(target, "tolto il ruolo di amministratore")
        security.record("admin_demoted", target, {})
        return {"ok": True}

    @router.patch("/api/admin/users/{user_id}/status")
    def update_user_status(user_id: str, data: UserStatusIn, admin=Depends(core.get_current_admin)):
        target = users.find_one({"id": user_id}, {"_id": 0, "password": 0})
        if not target:
            raise HTTPException(status_code=404, detail="Utente non trovato")
        if target.get("id") == admin.get("id") and data.banned:
            raise HTTPException(status_code=400, detail="Non puoi sospendere il tuo account")
        update = {"banned": bool(data.banned), "ban_reason": str(data.ban_reason or "") if data.banned else "", "updatedAt": _now()}
        users.update_one({"id": user_id}, {"$set": update})
        if data.banned:
            security.revoke_sessions(target, "account sospeso")
        security.record("user_banned" if data.banned else "user_unbanned", target, {"reason": update["ban_reason"]})
        return {"ok": True, **update}

    app.include_router(router)
    return authorize, effective
