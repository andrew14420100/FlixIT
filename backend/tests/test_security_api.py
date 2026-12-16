"""Sicurezza degli account: tentativi, registro, sessioni, password, verifica in due passaggi."""
import time

from conftest import unique_email
from services.security import totp_code, TOTP_STEP


def _code(secret, offset=0):
    return totp_code(secret, int(time.time() // TOTP_STEP) + offset)


def test_troppi_tentativi_sulla_stessa_email(api, make_user):
    user, _ = make_user(password="giusta-e-lunga")
    for _ in range(5):
        assert api.post("/api/auth/login", json={"email": user["email"], "password": "sbagliata"}).status_code == 401
    # Anche con la password giusta, per 15 minuti si aspetta: niente tentativi a raffica.
    r = api.post("/api/auth/login", json={"email": user["email"], "password": "giusta-e-lunga"})
    assert r.status_code == 429 and r.json()["detail"]["code"] == "too_many_attempts"


def test_troppi_tentativi_dallo_stesso_ip(api):
    ip = {"cf-connecting-ip": "203.0.113.77"}
    for i in range(25):
        api.post("/api/auth/login", json={"email": unique_email(f"ip{i}"), "password": "x"}, headers=ip)
    assert api.post("/api/auth/login", json={"email": unique_email("altro"), "password": "x"}, headers=ip).status_code == 429


def test_il_registro_annota_ip_e_motivo(api, core, make_user):
    user, _ = make_user()
    api.post("/api/auth/login", json={"email": user["email"], "password": "sbagliata"}, headers={"cf-connecting-ip": "198.51.100.9"})
    event = core.account_security.events.find_one({"type": "login_failed", "email": user["email"]})
    assert event and event["ip"] == "198.51.100.9" and event["details"]["reason"] == "credenziali"


def test_il_registro_admin_annota_chi_ha_agito(api, core, make_user):
    admin, token = make_user(role="superadmin")
    api.post("/api/admin/invites", token=token, json={"email": unique_email("registro")}, headers={"cf-connecting-ip": "198.51.100.10"})
    event = core.account_security.events.find_one({"type": "invite_created", "actor_id": admin["id"]})
    assert event and event["actor_email"] == admin["email"] and event["ip"] == "198.51.100.10"


def test_esci_da_tutti_i_dispositivi(api, make_user):
    _, token = make_user()
    r = api.post("/api/auth/logout-all", token=token)
    assert r.status_code == 200
    assert api.get("/api/auth/me", token=token).status_code == 401
    assert api.get("/api/auth/me", token=r.json()["token"]).status_code == 200


def test_cambio_password_e_email_chiedono_la_password_attuale(api, core, make_user):
    user, token = make_user(password="attuale-sicura")
    assert api.request("PUT", "/api/auth/profile", token=token, json={"password": "nuova-sicura-1"}).status_code == 401
    assert api.request("PUT", "/api/auth/profile", token=token, json={"password": "nuova-sicura-1", "current_password": "sbagliata"}).status_code == 401
    assert api.request("PUT", "/api/auth/profile", token=token, json={"email": unique_email("nuova")}).status_code == 401
    assert api.request("PUT", "/api/auth/profile", token=token, json={"name": "Nome nuovo"}).status_code == 200  # il nome no

    r = api.request("PUT", "/api/auth/profile", token=token, json={"password": "nuova-sicura-1", "current_password": "attuale-sicura"})
    assert r.status_code == 200
    assert api.get("/api/auth/me", token=token).status_code == 401  # la vecchia sessione è chiusa
    assert api.get("/api/auth/me", token=r.json()["token"]).status_code == 200
    assert api.request("PUT", "/api/auth/profile", token=r.json()["token"], json={"password": "1234567", "current_password": "nuova-sicura-1"}).status_code == 400


def test_eliminare_l_account_chiede_la_password(api, core, make_user):
    user, token = make_user(password="attuale-sicura")
    assert api.request("DELETE", "/api/auth/profile", token=token).status_code == 401
    assert api.request("DELETE", "/api/auth/profile", token=token, json={"password": "sbagliata"}).status_code == 401
    assert core.users.find_one({"id": user["id"]})
    assert api.request("DELETE", "/api/auth/profile", token=token, json={"password": "attuale-sicura"}).status_code == 200
    assert core.users.find_one({"id": user["id"]}) is None
    _, super_token = make_user(role="superadmin", password="attuale-sicura")
    assert api.request("DELETE", "/api/auth/profile", token=super_token, json={"password": "attuale-sicura"}).status_code == 400


def test_verifica_in_due_passaggi_completa(api, core, make_user):
    user, token = make_user(password="password-sicura")
    assert api.post("/api/auth/2fa/setup", token=token, json={"password": "sbagliata"}).status_code == 401
    setup = api.post("/api/auth/2fa/setup", token=token, json={"password": "password-sicura"})
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    assert setup.json()["otpauth"].startswith("otpauth://totp/") and "<svg" in setup.json()["qr_svg"]

    assert api.post("/api/auth/2fa/enable", token=token, json={"code": "000000"}).status_code == 400
    enabled = api.post("/api/auth/2fa/enable", token=token, json={"code": _code(secret)})
    assert enabled.status_code == 200, enabled.text
    codes = enabled.json()["recovery_codes"]
    assert len(codes) == 10

    # Il segreto non compare mai nelle risposte che descrivono l'utente.
    me = api.get("/api/auth/me", token=enabled.json()["token"]).text
    assert secret not in me and "recovery" not in me

    login = {"email": user["email"], "password": "password-sicura"}
    r = api.post("/api/auth/login", json=login)
    assert r.status_code == 401 and r.json()["detail"]["code"] == "otp_required"
    assert api.post("/api/auth/login", json={**login, "otp": "123456"}).status_code == 401
    code = _code(secret)
    core.db["mfa"].update_one({"user_id": user["id"]}, {"$set": {"last_step": 0}})
    assert api.post("/api/auth/login", json={**login, "otp": code}).status_code == 200
    # Lo stesso codice non si riusa.
    assert api.post("/api/auth/login", json={**login, "otp": code}).status_code == 401
    # Codice di recupero: una volta sola.
    assert api.post("/api/auth/login", json={**login, "otp": codes[0]}).status_code == 200
    assert api.post("/api/auth/login", json={**login, "otp": codes[0]}).status_code == 401

    new_token = enabled.json()["token"]
    assert api.post("/api/auth/2fa/disable", token=new_token, json={"password": "password-sicura", "code": "000000"}).status_code == 400
    assert api.post("/api/auth/2fa/disable", token=new_token, json={"password": "password-sicura", "code": codes[1]}).status_code == 200
    assert api.post("/api/auth/login", json=login).status_code == 200


def test_2fa_obbligatoria_per_gli_admin(api, core, make_user, monkeypatch):
    _, token = make_user(role="admin", admin_role_id="completo")
    monkeypatch.setattr(core.account_security, "get_settings", lambda: {"require_admin_2fa": True})
    r = api.get("/api/admin/invites", token=token)
    assert r.status_code == 403 and r.json()["detail"]["code"] == "mfa_required"
    assert api.get("/api/admin/me", token=token).status_code == 200  # il pannello può chiedere di attivarla
    assert api.get("/api/auth/security", token=token).json()["required"] is True


def test_azzeramento_2fa_solo_completo_e_revoca_secondo_permessi(api, core, make_user):
    target, target_token = make_user()
    _, support = make_user(role="admin", admin_role_id="supporto")
    _, completo = make_user(role="admin", admin_role_id="completo")
    owner, superadmin = make_user(role="superadmin")
    # Azzerare la 2FA altrui è riservato a superadmin/amministratore completo.
    assert api.post(f"/api/admin/users/{target['id']}/mfa-reset", token=support).status_code == 403
    assert api.post(f"/api/admin/users/{target['id']}/mfa-reset", token=completo).status_code == 200
    assert api.get("/api/auth/me", token=target_token).status_code == 401
    # Sull'account superadmin del proprietario: riservato a lui.
    assert api.post(f"/api/admin/users/{owner['id']}/mfa-reset", token=completo).status_code == 403
    assert api.post(f"/api/admin/users/{target['id']}/mfa-reset", token=superadmin).status_code == 200
    _, t2 = make_user()
    other, t3 = make_user()
    # Revoca sessioni: supporto ha users_reset_password.
    assert api.post(f"/api/admin/users/{other['id']}/revoke-sessions", token=support).status_code == 200
    assert api.get("/api/auth/me", token=t3).status_code == 401
    assert api.get("/api/auth/me", token=t2).status_code == 200


def test_riepilogo_sicurezza(api, make_user):
    _, reader = make_user(role="admin", admin_role_id="lettura")
    _, redazione = make_user(role="admin", admin_role_id="redazione")
    r = api.get("/api/admin/security/summary", token=reader)
    assert r.status_code == 200 and "admins_without_2fa" in r.json()
    # Editor/redazione non ha security_view; le impostazioni sono solo per i completi.
    assert api.get("/api/admin/security/summary", token=redazione).status_code == 403
    assert api.request("PUT", "/api/admin/security/settings", token=reader, json={"require_admin_2fa": False}).status_code == 403
    _, completo = make_user(role="admin", admin_role_id="completo")
    # False = valore predefinito: prova la scrittura senza cambiare lo stato per gli altri test.
    assert api.request("PUT", "/api/admin/security/settings", token=completo, json={"require_admin_2fa": False}).status_code == 200
