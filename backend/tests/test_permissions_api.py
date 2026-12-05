"""Ruoli e permessi del pannello di amministrazione."""
from services.admin_permissions import ALL_PERMISSIONS, required_permission


def test_mappa_dei_permessi():
    assert required_permission("/api/admin/me", "GET") is None
    assert required_permission("/api/admin/users", "GET") == "users_view"
    assert required_permission("/api/admin/users/abc/status", "PATCH") == "users_edit"
    assert required_permission("/api/admin/users/abc", "PATCH") == "__superadmin__"
    assert required_permission("/api/admin/users/abc", "DELETE") == "users_delete"
    assert required_permission("/api/admin/menu", "POST") == "home_edit"
    assert required_permission("/api/admin/telegram/run", "POST") == "telegram_manage"
    assert required_permission("/api/admin/ads", "POST") == "ads_create"
    assert required_permission("/api/admin/ads/1", "DELETE") == "ads_delete"
    assert required_permission("/api/admin/roles", "GET") == "__superadmin__"
    # Una rotta che nessuno ha previsto è riservata al superadmin, non aperta a tutti.
    assert required_permission("/api/admin/qualcosa-di-nuovo", "GET") == "__superadmin__"


def test_ogni_rotta_admin_ha_un_permesso_deciso(core):
    """Le sole rotte admin riservate al superadmin devono essere quelle volute: una rotta nuova
    finita qui per dimenticanza fa fallire il test, invece di restare chiusa o aperta in silenzio."""
    import server

    expected_superadmin = (
        "/api/admin/admins", "/api/admin/roles", "/api/admin/security/settings",
        "/api/admin/users/{user_id}", "/api/admin/users/{user_id}/mfa-reset", "/api/admin/torrent",
        "/api/admin/cleanup-uploads", "/api/admin/performance",
        "/api/admin/watch-videos",  # video di «Guarda»: solo superadmin
        "/api/admin/health",  # stato interno di memoria e cache: solo superadmin
    )
    unexpected = []
    for route in server.app.routes:
        path = getattr(route, "path", "")
        if not path.startswith("/api/admin/") or path == "/api/admin/login":
            continue
        for method in sorted(getattr(route, "methods", []) or []):
            needed = required_permission(path.replace("{", "x").replace("}", ""), method)
            if needed == "__superadmin__" and not path.startswith(expected_superadmin):
                unexpected.append(f"{method} {path}")
            if needed not in (None, "__superadmin__"):
                assert needed in ALL_PERMISSIONS, (path, needed)
    assert unexpected == [], "rotte admin senza permesso deciso: " + ", ".join(unexpected)


def test_ruoli_gestiti_solo_dal_superadmin(api, core, make_user):
    _, superadmin = make_user(role="superadmin")
    _, admin = make_user(role="admin", admin_role_id="completo")
    assert api.get("/api/admin/roles", token=admin).status_code == 403
    roles = api.get("/api/admin/roles", token=superadmin).json()
    assert {"completo", "redazione", "supporto", "lettura"} <= {r["id"] for r in roles["items"]}

    created = api.post("/api/admin/roles", token=superadmin, json={"name": "Solo Telegram", "permissions": {"telegram_view": True, "telegram_manage": True, "inventato": True}})
    assert created.status_code == 200
    role = created.json()
    assert role["permissions"]["telegram_manage"] is True and "inventato" not in role["permissions"]
    assert api.request("DELETE", "/api/admin/roles/completo", token=superadmin).status_code == 400

    target, target_token = make_user(role="admin", admin_role_id="lettura")
    assert api.request("PUT", f"/api/admin/admins/{target['id']}/role", token=superadmin, json={"admin_role_id": role["id"]}).status_code == 200
    assert api.get("/api/auth/me", token=target_token).status_code == 401  # cambio di ruolo: sessioni chiuse
    assert api.request("DELETE", f"/api/admin/roles/{role['id']}", token=superadmin).status_code == 409
    assert api.post(f"/api/admin/admins/{target['id']}/demote", token=superadmin).status_code == 200
    assert core.users.find_one({"id": target["id"]})["role"] == "user"
    assert api.request("DELETE", f"/api/admin/roles/{role['id']}", token=superadmin).status_code == 200


def test_i_permessi_del_ruolo_valgono_davvero(api, make_user):
    _, reader = make_user(role="admin", admin_role_id="lettura")
    _, editor = make_user(role="admin", admin_role_id="redazione")
    _, nobody = make_user(role="admin")  # amministratore senza ruolo: nessun permesso
    assert api.get("/api/admin/menu", token=reader).status_code == 200
    menu_item = {"name": "Prova permessi", "path": "/prova-permessi", "order": 99, "active": False}
    assert api.post("/api/admin/menu", token=reader, json=menu_item).status_code == 403
    assert api.get("/api/admin/users", token=editor).status_code == 403
    assert api.get("/api/admin/users", token=reader).status_code == 200
    assert api.get("/api/admin/menu", token=nobody).status_code == 403
    assert api.get("/api/admin/me", token=nobody).status_code == 200


def test_nessun_admin_agisce_su_un_altro_admin(api, make_user):
    other_admin, other_token = make_user(role="admin", admin_role_id="lettura")
    _, support = make_user(role="admin", admin_role_id="supporto")
    assert api.post(f"/api/admin/users/{other_admin['id']}/revoke-sessions", token=support).status_code == 403
    assert api.request("PATCH", f"/api/admin/users/{other_admin['id']}/status", token=support, json={"banned": True}).status_code == 403
    assert api.get("/api/auth/me", token=other_token).status_code == 200
