"""Ruoli e permessi del pannello di amministrazione."""
from services.admin_permissions import ALL_PERMISSIONS, required_permission


def test_mappa_dei_permessi():
    assert required_permission("/api/admin/me", "GET") is None
    assert required_permission("/api/admin/users", "GET") == "users_view"
    assert required_permission("/api/admin/users/abc/status", "PATCH") == "users_edit"
    assert required_permission("/api/admin/users/abc", "PATCH") == "__admin__"
    assert required_permission("/api/admin/users/abc", "DELETE") == "users_delete"
    assert required_permission("/api/admin/menu", "POST") == "home_edit"
    assert required_permission("/api/admin/telegram/run", "POST") == "telegram_manage"
    assert required_permission("/api/admin/ads", "POST") == "ads_create"
    assert required_permission("/api/admin/ads/1", "DELETE") == "ads_delete"
    assert required_permission("/api/admin/crypto-payment", "GET") == "payments_view"
    assert required_permission("/api/admin/crypto-payment", "PUT") == "__admin__"
    # La verifica manuale attiva Premium: solo superadmin/admin completo,
    # non basta payments_view o refunds_manage dei ruoli limitati.
    assert required_permission(
        "/api/admin/payments/abc/crypto-manual-verify", "POST"
    ) == "__admin__"
    assert required_permission("/api/admin/roles", "GET") == "__admin__"
    # Una rotta che nessuno ha previsto è per admin/superadmin, non aperta a tutti.
    assert required_permission("/api/admin/qualcosa-di-nuovo", "GET") == "__admin__"


def test_ogni_rotta_admin_ha_un_permesso_deciso(core):
    """Le rotte admin senza permesso devono essere quelle volute: una rotta nuova
    finita qui per dimenticanza fa fallire il test. Sono riservate a superadmin e
    amministratore completo, non a editor e altri ruoli limitati."""
    import server

    expected_admin_full = (
        "/api/admin/admins", "/api/admin/roles", "/api/admin/security/settings",
        "/api/admin/users/{user_id}", "/api/admin/users/{user_id}/mfa-reset", "/api/admin/torrent",
        "/api/admin/cleanup-uploads", "/api/admin/performance",
        "/api/admin/health",  # stato interno di memoria e cache: admin/superadmin
    )
    # Eccezioni decise per singolo metodo: la lettura crypto usa payments_view,
    # mentre modifica della destinazione dei fondi e verifica manuale che
    # attiva Premium sono solo admin completo.
    expected_admin_full_methods = {
        ("PUT", "/api/admin/crypto-payment"),
        ("POST", "/api/admin/payments/{tx_id}/crypto-manual-verify"),
    }
    unexpected = []
    for route in server.app.routes:
        path = getattr(route, "path", "")
        if not path.startswith("/api/admin/") or path == "/api/admin/login":
            continue
        for method in sorted(getattr(route, "methods", []) or []):
            needed = required_permission(path.replace("{", "x").replace("}", ""), method)
            if needed == "__admin__" and not path.startswith(expected_admin_full) \
                    and (method, path) not in expected_admin_full_methods:
                unexpected.append(f"{method} {path}")
            if needed not in (None, "__admin__"):
                assert needed in ALL_PERMISSIONS, (path, needed)
    assert unexpected == [], "rotte admin senza permesso deciso: " + ", ".join(unexpected)


def test_admin_completo_uguale_superadmin_ruoli_e_team(api, core, make_user):
    """Amministratore completo = superadmin: stessi poteri su ruoli, team e pannello."""
    _, superadmin = make_user(role="superadmin")
    _, admin = make_user(role="admin", admin_role_id="completo")
    assert api.get("/api/admin/roles", token=admin).status_code == 200
    roles = api.get("/api/admin/roles", token=superadmin).json()
    assert {"completo", "redazione", "supporto", "lettura"} <= {r["id"] for r in roles["items"]}
    me = api.get("/api/admin/permissions/me", token=admin).json()
    assert me["is_owner"] is False
    assert all(me["permissions"].values()) and set(me["permissions"]) == set(ALL_PERMISSIONS)

    created = api.post("/api/admin/roles", token=admin, json={"name": "Solo Telegram", "permissions": {"telegram_view": True, "telegram_manage": True, "inventato": True}})
    assert created.status_code == 200
    role = created.json()
    assert role["permissions"]["telegram_manage"] is True and "inventato" not in role["permissions"]
    assert api.request("DELETE", "/api/admin/roles/completo", token=admin).status_code == 400

    target, target_token = make_user(role="user")
    assert api.request("PUT", f"/api/admin/admins/{target['id']}/role", token=admin, json={"admin_role_id": role["id"]}).status_code == 200
    assert api.get("/api/auth/me", token=target_token).status_code == 401  # cambio di ruolo: sessioni chiuse
    assert api.request("DELETE", f"/api/admin/roles/{role['id']}", token=admin).status_code == 409
    assert api.post(f"/api/admin/admins/{target['id']}/demote", token=admin).status_code == 200
    assert core.users.find_one({"id": target["id"]})["role"] == "user"
    assert api.request("DELETE", f"/api/admin/roles/{role['id']}", token=admin).status_code == 200
    assert api.get("/api/admin/admins", token=admin).status_code == 200


def test_editor_e_ruoli_limitati_non_vedono_sezioni_riservate(api, make_user):
    """Editor/redazione: home sì, Utenti/Team/Sicurezza no. Lettura: vede, non modifica."""
    _, editor = make_user(role="admin", admin_role_id="redazione")
    _, reader = make_user(role="admin", admin_role_id="lettura")
    _, nobody = make_user(role="admin")  # senza ruolo storico: amministratore completo
    menu_item = {"name": "Prova permessi", "path": "/prova-permessi", "order": 99, "active": False}
    me = api.get("/api/admin/permissions/me", token=editor).json()
    assert me["is_full_admin"] is False
    assert me["permissions"]["home_view"] is True and me["permissions"]["users_view"] is False
    assert api.get("/api/admin/hero", token=editor).status_code == 200
    assert api.get("/api/admin/menu", token=editor).status_code == 200
    for path in ("/api/admin/users", "/api/admin/admins", "/api/admin/roles", "/api/admin/security/summary"):
        r = api.get(path, token=editor)
        assert r.status_code == 403, path
        assert r.json()["detail"]["message"] == "Il tuo ruolo non comprende questa azione"
    assert api.get("/api/admin/menu", token=reader).status_code == 200
    assert api.post("/api/admin/menu", token=reader, json=menu_item).status_code == 403
    assert api.get("/api/admin/users", token=reader).status_code == 200  # sola lettura: users_view sì
    assert api.get("/api/admin/admins", token=reader).status_code == 403  # Team: solo completi
    assert api.get("/api/admin/users", token=nobody).status_code == 200
    assert api.get("/api/admin/me", token=nobody).status_code == 200


def test_crypto_payment_lettura_pagamenti_modifica_solo_admin_completo(api, make_user):
    """Supporto ha payments_view: legge le impostazioni crypto, non le cambia.
    Amministratore completo e superadmin possono anche modificarle."""
    _, support = make_user(role="admin", admin_role_id="supporto")
    _, full_admin = make_user(role="admin", admin_role_id="completo")
    _, superadmin = make_user(role="superadmin")
    payload = {
        "enabled": True,
        "payment_url": "https://pay.example.com/crypto/andrea",
        "network": "Tron (TRC20)",
        "currency": "USDT",
        "address": "TXYZabc1234567890publicAddress",
        "instructions": "Indica il riferimento nella nota.",
    }

    assert api.get("/api/admin/crypto-payment", token=support).status_code == 200
    denied = api.request("PUT", "/api/admin/crypto-payment", token=support, json=payload)
    assert denied.status_code == 403
    assert denied.json()["detail"]["message"] == "Il tuo ruolo non comprende questa azione"

    assert api.request("PUT", "/api/admin/crypto-payment", token=full_admin, json=payload).status_code == 200
    assert api.get("/api/admin/crypto-payment", token=full_admin).json()["address"] == payload["address"]
    assert api.request("PUT", "/api/admin/crypto-payment", token=superadmin,
                       json={**payload, "enabled": False}).status_code == 200


def test_admin_agisce_su_altri_admin_ma_non_sul_superadmin(api, core, make_user):
    owner, owner_token = make_user(role="superadmin")
    _, admin = make_user(role="admin", admin_role_id="completo")
    other_admin, other_token = make_user(role="admin", admin_role_id="redazione")
    # Amministratore completo su un altro admin: stessi poteri del superadmin.
    assert api.post(f"/api/admin/users/{other_admin['id']}/revoke-sessions", token=admin).status_code == 200
    assert api.get("/api/auth/me", token=other_token).status_code == 401
    # Sull'account superadmin del proprietario: riservato a lui.
    assert api.post(f"/api/admin/users/{owner['id']}/revoke-sessions", token=admin).status_code == 403
    assert api.request("PATCH", f"/api/admin/users/{owner['id']}/status", token=admin, json={"banned": True}).status_code == 403
    assert api.request("PATCH", f"/api/admin/users/{owner['id']}", token=admin, json={"role": "user"}).status_code == 403
    assert api.request("DELETE", f"/api/admin/users/{owner['id']}", token=admin).status_code == 403
    assert api.get("/api/auth/me", token=owner_token).status_code == 200
    # Promuovere un altro a superadmin: solo il proprietario.
    plain, _ = make_user(role="user")
    assert api.request("PATCH", f"/api/admin/users/{plain['id']}", token=admin, json={"role": "superadmin"}).status_code == 403
    assert api.request("PATCH", f"/api/admin/users/{plain['id']}", token=admin, json={"role": "admin"}).status_code == 200
    assert core.users.find_one({"id": plain["id"]})["role"] == "admin"
