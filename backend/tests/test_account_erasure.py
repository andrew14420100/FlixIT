"""Eliminando un account spariscono tutti i dati collegati, non solo il profilo."""
import uuid

SEEDS = (
    ("user_lists", "user_id"), ("watch_progress", "user_id"), ("notifications", "user_id"),
    ("release_alerts", "user_id"), ("price_alerts", "user_id"), ("telegram_link_codes", "user_id"),
)


def seed(core, user_id):
    db = core.db
    for name, field in SEEDS:
        db[name].insert_one({field: user_id, "key": f"movie:{uuid.uuid4().hex[:6]}", "marker": "erasure-test"})
    db["telegram_links"].insert_one({"_id": user_id, "chat_id": 1})
    ticket_id = str(uuid.uuid4())
    db["tickets"].insert_one({"id": ticket_id, "user_id": user_id, "status": "open"})
    db["ticket_messages"].insert_one({"ticket_id": ticket_id, "text": "ciao"})
    db["files"].insert_one({"id": str(uuid.uuid4()), "owner_id": user_id, "is_deleted": False})
    return ticket_id


def leftovers(core, user_id, ticket_id):
    db = core.db
    found = {name: db[name].count_documents({field: user_id}) for name, field in SEEDS}
    found["telegram_links"] = db["telegram_links"].count_documents({"_id": user_id})
    found["tickets"] = db["tickets"].count_documents({"user_id": user_id})
    found["ticket_messages"] = db["ticket_messages"].count_documents({"ticket_id": ticket_id})
    found["files_attivi"] = db["files"].count_documents({"owner_id": user_id, "is_deleted": False})
    return {k: v for k, v in found.items() if v}


def test_l_utente_elimina_il_proprio_account(api, core, make_user):
    user, token = make_user(password="password-di-test")
    ticket_id = seed(core, user["id"])
    r = api.request("DELETE", "/api/auth/profile", token=token, json={"password": "password-di-test"})
    assert r.status_code == 200, r.text
    assert core.users.count_documents({"id": user["id"]}) == 0
    assert leftovers(core, user["id"], ticket_id) == {}


def test_l_amministratore_elimina_un_account(api, core, make_user):
    _, admin = make_user(role="superadmin")
    user, _ = make_user()
    ticket_id = seed(core, user["id"])
    r = api.request("DELETE", f"/api/admin/users/{user['id']}", token=admin)
    assert r.status_code == 200, r.text
    assert leftovers(core, user["id"], ticket_id) == {}
