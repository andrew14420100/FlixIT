"""Pannello admin: inviti monouso, link di accesso, regole sugli account amministrativi.

Regressioni coperte:
- dic. 2026: la rotta di creazione utenti non era registrata («Method Not Allowed»);
- dic. 2026: il «primo accesso» dava una sessione a chiunque conoscesse l'email;
- dic. 2026: il superadmin veniva creato con una password pubblicata nel repository.
"""
import asyncio
import hashlib
from datetime import datetime, timedelta, timezone

from conftest import unique_email


def _token(url):
    return url.rsplit("/invito/", 1)[1]


def test_le_rotte_sono_registrate(core):
    import server

    paths = {getattr(r, "path", "") for r in server.app.routes}
    for path in ("/api/admin/invites", "/api/admin/users/manual-create", "/api/auth/invite/{token}",
                 "/api/auth/invite/{token}/accept", "/api/admin/users/{user_id}/access-link"):
        assert path in paths, path


def test_invito_completo_di_un_nuovo_utente(api, core, make_user):
    _, admin_token = make_user(role="superadmin")
    email = unique_email("invitato")
    r = api.post("/api/admin/invites", token=admin_token, json={"email": email.upper(), "name": "Mario Rossi"})
    assert r.status_code == 200, r.text
    url = r.json()["url"]
    assert "/invito/" in url
    token = _token(url)

    # Nel database c'è solo l'hash del token, mai il token.
    doc = core.db["invites"].find_one({"email": email})
    assert doc["token_hash"] == hashlib.sha256(token.encode()).hexdigest()
    assert token not in str(doc)
    assert core.users.find_one({"email": email}) is None  # l'account nasce solo all'accettazione

    info = api.get(f"/api/auth/invite/{token}")
    assert info.status_code == 200 and info.json()["email"] == email

    assert api.post(f"/api/auth/invite/{token}/accept", json={"password": "corta"}).status_code == 400
    ok = api.post(f"/api/auth/invite/{token}/accept", json={"password": "una-password-sicura"})
    assert ok.status_code == 200, ok.text
    assert api.get("/api/auth/me", token=ok.json()["token"]).json()["email"] == email
    user = core.users.find_one({"email": email})
    assert user["role"] == "user" and user["name"] == "Mario Rossi"

    # Il link vale una volta sola.
    assert api.post(f"/api/auth/invite/{token}/accept", json={"password": "un'altra-password"}).status_code == 410
    assert api.get(f"/api/auth/invite/{token}").status_code == 410
    listed = {i["email"]: i["status"] for i in api.get("/api/admin/invites", token=admin_token).json()["items"]}
    assert listed[email] == "usato"
    core.users.delete_one({"email": email})


def test_crea_utente_dal_pannello_genera_un_invito(api, core, make_user):
    _, token = make_user(role="superadmin")
    email = unique_email("pannello")
    r = api.post("/api/admin/users/manual-create", token=token, json={"name": "Dal pannello", "email": email})
    assert r.status_code == 200, r.text
    assert "/invito/" in r.json()["url"]
    assert core.users.find_one({"email": email}) is None


def test_invito_rifiutato_per_email_esistente(api, make_user):
    existing, _ = make_user()
    _, token = make_user(role="superadmin")
    assert api.post("/api/admin/invites", token=token, json={"email": existing["email"]}).status_code == 409


def test_invito_revocato_o_scaduto_non_funziona(api, core, make_user):
    _, token = make_user(role="superadmin")
    revoked = api.post("/api/admin/invites", token=token, json={"email": unique_email("revoca")}).json()
    assert api.request("DELETE", f"/api/admin/invites/{revoked['invite']['id']}", token=token).status_code == 200
    assert api.post(f"/api/auth/invite/{_token(revoked['url'])}/accept", json={"password": "una-password-sicura"}).status_code == 410

    expired = api.post("/api/admin/invites", token=token, json={"email": unique_email("scaduto")}).json()
    core.db["invites"].update_one({"id": expired["invite"]["id"]}, {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(minutes=1)}})
    assert api.post(f"/api/auth/invite/{_token(expired['url'])}/accept", json={"password": "una-password-sicura"}).status_code == 410


def test_un_invito_non_si_usa_due_volte_nemmeno_insieme(api, core, make_user):
    _, token = make_user(role="superadmin")
    email = unique_email("gara")
    url = api.post("/api/admin/invites", token=token, json={"email": email}).json()["url"]
    path = f"/api/auth/invite/{_token(url)}/accept"

    async def both():
        return await asyncio.gather(*(api.arequest("POST", path, json={"password": "una-password-sicura"}) for _ in range(4)))

    codes = sorted(r.status_code for r in api.loop.run_until_complete(both()))
    assert codes.count(200) == 1, codes
    assert core.users.count_documents({"email": email}) == 1
    core.users.delete_one({"email": email})


def test_primo_accesso_con_sola_email_chiuso(api, core, make_user):
    # Anche un vecchio account «in attesa di primo accesso» non entra più con la sola email.
    pending, _ = make_user(created_by_admin=True, first_access_pending=True, must_reset_password=True)
    r = api.post("/api/auth/first-access", json={"email": pending["email"]})
    assert r.status_code == 200 and r.json() == {"eligible": False}


def test_chi_puo_invitare(api, make_user):
    _, user_token = make_user()
    _, reader = make_user(role="admin", admin_role_id="lettura")
    _, support = make_user(role="admin", admin_role_id="supporto")
    _, completo = make_user(role="admin", admin_role_id="completo")
    _, superadmin = make_user(role="superadmin")
    assert api.post("/api/admin/invites", token=user_token, json={"email": unique_email()}).status_code == 403
    # Solo chi ha users_create invita utenti: supporto e completo sì, lettura/editor no.
    assert api.post("/api/admin/invites", token=reader, json={"email": unique_email()}).status_code == 403
    assert api.post("/api/admin/invites", token=support, json={"email": unique_email()}).status_code == 200
    # Invitare un amministratore spetta a superadmin e amministratore completo.
    assert api.post("/api/admin/invites", token=support, json={"email": unique_email(), "role": "admin", "admin_role_id": "lettura"}).status_code == 403
    assert api.post("/api/admin/invites", token=completo, json={"email": unique_email(), "role": "admin", "admin_role_id": "redazione"}).status_code == 200
    r = api.post("/api/admin/invites", token=superadmin, json={"email": unique_email(), "role": "admin"})
    assert r.status_code == 200  # senza ruolo: default «completo», accesso pieno


def test_invito_di_un_amministratore(api, core, make_user):
    _, superadmin = make_user(role="superadmin")
    email = unique_email("nuovo-admin")
    url = api.post("/api/admin/invites", token=superadmin, json={"email": email, "role": "admin", "admin_role_id": "redazione"}).json()["url"]
    ok = api.post(f"/api/auth/invite/{_token(url)}/accept", json={"password": "una-password-sicura"})
    assert ok.status_code == 200
    user = core.users.find_one({"email": email})
    assert user["role"] == "admin" and user["admin_role_id"] == "redazione"
    perms = api.get("/api/admin/permissions/me", token=ok.json()["token"]).json()
    assert perms["admin_role"]["id"] == "redazione"
    # Editor/redazione: permessi del ruolo, niente Utenti/Team.
    assert perms["is_owner"] is False and perms["is_full_admin"] is False
    assert perms["permissions"]["catalog_edit"] is True and perms["permissions"]["users_view"] is False
    assert not all(perms["permissions"].values())
    core.users.delete_one({"email": email})


def test_link_di_accesso_per_un_account_esistente(api, core, make_user):
    user, old_token = make_user(password="vecchia-password")
    _, admin_token = make_user(role="admin", admin_role_id="supporto")
    r = api.post(f"/api/admin/users/{user['id']}/access-link", token=admin_token)
    assert r.status_code == 200, r.text
    ok = api.post(f"/api/auth/invite/{_token(r.json()['url'])}/accept", json={"password": "nuova-password-sicura"})
    assert ok.status_code == 200
    assert api.get("/api/auth/me", token=old_token).status_code == 401  # sessioni precedenti chiuse
    assert api.post("/api/auth/login", json={"email": user["email"], "password": "vecchia-password"}).status_code == 401
    assert api.post("/api/auth/login", json={"email": user["email"], "password": "nuova-password-sicura"}).status_code == 200


def test_link_di_accesso_admin_come_superadmin_ma_non_sul_proprietario(api, make_user):
    target, _ = make_user(role="admin", admin_role_id="lettura")
    owner, _ = make_user(role="superadmin")
    _, support = make_user(role="admin", admin_role_id="supporto")
    # Supporto ha users_reset_password: link per un altro admin sì, proprietario no.
    assert api.post(f"/api/admin/users/{target['id']}/access-link", token=support).status_code == 200
    # Sull'account superadmin del proprietario: riservato a lui.
    assert api.post(f"/api/admin/users/{owner['id']}/access-link", token=support).status_code == 403


def test_nessun_account_con_password_predefinita(core):
    import premium

    assert core.users.find_one({"email": "admin@admin.com"}) is None
    assert not hasattr(premium, "DEFAULT_SUPERADMIN_PASSWORD")
    assert "admin@admin.com" not in premium.SUPERADMIN_EMAILS


def test_account_con_password_trapelata_viene_bloccato(api, core, make_user):
    admin, token = make_user(role="superadmin", password="Admin123!")
    report = core.account_security.harden_admin_accounts("https://example.test", core.create_access_link)
    assert admin["email"] in report["locked"]
    assert api.get("/api/admin/me", token=token).status_code == 401  # sessione chiusa
    r = api.post("/api/admin/login", json={"email": admin["email"], "password": "Admin123!"})
    assert r.status_code == 403 and r.json()["detail"]["code"] == "account_locked"
    # Recupero: link di accesso, nuova password, account sbloccato.
    link = core.create_access_link(core.users.find_one({"id": admin["id"]}), reason="test")
    assert api.post(f"/api/auth/invite/{_token(link)}/accept", json={"password": "Admin123!"}).status_code == 400
    assert api.post(f"/api/auth/invite/{_token(link)}/accept", json={"password": "finalmente-sicura"}).status_code == 200
    assert api.post("/api/admin/login", json={"email": admin["email"], "password": "finalmente-sicura"}).status_code == 200


def test_admin_con_password_da_cambiare_non_usa_il_pannello(api, core, make_user):
    admin, token = make_user(role="superadmin", must_reset_password=True)
    email = unique_email("bloccato")
    r = api.post("/api/admin/invites", token=token, json={"email": email})
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "password_reset_required"
    assert api.get("/api/admin/me", token=token).status_code == 200
    changed = api.request("PUT", "/api/auth/profile", token=token, json={"password": "una-password-nuova"})
    assert changed.status_code == 200, changed.text
    assert api.post("/api/admin/invites", token=changed.json()["token"], json={"email": email}).status_code == 200
