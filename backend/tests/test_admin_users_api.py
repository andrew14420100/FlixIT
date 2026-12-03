"""Pannello admin: creazione manuale degli utenti e primo accesso.

Regressione del dicembre 2026: in produzione la rotta di creazione non era registrata
(il servizio dipendeva da sitecustomize.py) e il pannello rispondeva "Method Not Allowed".
"""
from conftest import unique_email


def test_le_rotte_sono_registrate(core):
    import server

    paths = {getattr(r, "path", "") for r in server.app.routes}
    assert "/api/admin/users/manual-create" in paths
    assert "/api/auth/first-access" in paths
    assert "/api/auth/first-access-complete" in paths


def test_superadmin_crea_un_utente(api, core, make_user):
    _, token = make_user(role="superadmin")
    email = unique_email("nuovo")
    r = api.post("/api/admin/users/manual-create", token=token, json={"name": "Mario Rossi", "email": email.upper()})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] is True and body["first_access_pending"] is True
    assert body["user"]["email"] == email
    assert body["user"]["must_reset_password"] is True
    assert "password" not in body["user"]

    stored = core.users.find_one({"email": email})
    assert stored["role"] == "user" and stored["created_by_admin"] is True
    assert stored["password"].startswith("$2")  # segreto inutilizzabile, mai restituito
    assert core.admin_logs.find_one({"action": "user_manual_create", "contentId": stored["id"]})

    # Stessa email: conflitto, non un secondo account.
    again = api.post("/api/admin/users/manual-create", token=token, json={"name": "Mario", "email": email})
    assert again.status_code == 409
    assert core.users.count_documents({"email": email}) == 1
    core.users.delete_one({"email": email})


def test_creazione_rifiutata_a_chi_non_e_admin(api, core, make_user):
    _, token = make_user(role="user")
    email = unique_email("intruso")
    r = api.post("/api/admin/users/manual-create", token=token, json={"name": "X", "email": email})
    assert r.status_code == 403
    assert api.post("/api/admin/users/manual-create", json={"name": "X", "email": email}).status_code in (401, 403)
    assert core.users.find_one({"email": email}) is None


def test_dati_non_validi(api, make_user):
    _, token = make_user(role="superadmin")
    assert api.post("/api/admin/users/manual-create", token=token, json={"name": "X", "email": "non-email"}).status_code == 422
    assert api.post("/api/admin/users/manual-create", token=token, json={"name": "", "email": unique_email()}).status_code == 422
    r = api.post("/api/admin/users/manual-create", token=token, json={"name": "X", "email": unique_email(), "plan_id": "piano-inesistente"})
    assert r.status_code == 404


def test_primo_accesso_solo_per_utenti_creati_dall_admin(api, core, make_user):
    _, admin_token = make_user(role="superadmin")
    email = unique_email("primo")
    assert api.post("/api/admin/users/manual-create", token=admin_token, json={"name": "Primo", "email": email}).status_code == 200

    r = api.post("/api/auth/first-access", json={"email": email})
    assert r.status_code == 200
    assert r.json()["eligible"] is True and r.json()["token"]

    # Un utente registrato normalmente non può entrare senza password.
    normal, _ = make_user(role="user")
    assert api.post("/api/auth/first-access", json={"email": normal["email"]}).json() == {"eligible": False}

    # Completato il primo accesso, l'email da sola non basta più.
    assert api.post("/api/auth/first-access-complete", token=r.json()["token"]).status_code == 200
    assert api.post("/api/auth/first-access", json={"email": email}).json() == {"eligible": False}
    core.users.delete_one({"email": email})


def test_nessun_account_con_password_predefinita(core):
    # All'avvio non si crea più admin@admin.com con la password scritta nel repository.
    import premium

    assert core.users.find_one({"email": "admin@admin.com"}) is None
    assert not hasattr(premium, "DEFAULT_SUPERADMIN_PASSWORD")
    assert "admin@admin.com" not in premium.SUPERADMIN_EMAILS


def test_admin_con_password_da_cambiare_non_usa_il_pannello(api, core, make_user):
    admin, token = make_user(role="superadmin", must_reset_password=True)
    email = unique_email("bloccato")
    r = api.post("/api/admin/users/manual-create", token=token, json={"name": "X", "email": email})
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "password_reset_required"
    assert core.users.find_one({"email": email}) is None
    # Il profilo resta leggibile, così il pannello può chiedere il cambio password.
    assert api.get("/api/admin/me", token=token).status_code == 200

    # Dopo il cambio password il pannello torna utilizzabile con il nuovo token.
    changed = api.request("PUT", "/api/auth/profile", token=token, json={"password": "una-password-nuova"})
    assert changed.status_code == 200, changed.text
    new_token = changed.json()["token"]
    assert api.post("/api/admin/users/manual-create", token=new_token, json={"name": "X", "email": email}).status_code == 200
    core.users.delete_one({"email": email})
