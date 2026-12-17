"""Pagamento Premium in criptovalute gestito dall'admin.

Fake DB in memoria: settings persistenti in app_settings, lettura pubblica
solo campi pubblici se attivo, lettura admin con permesso payments_view e
scrittura solo superadmin/admin completo, validazione https,
mai segreti salvati, avvio pagamento = transazione pending sul link admin.
"""
import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

import premium
from services.admin_permissions import required_permission


class FakeCursor(list):
    def sort(self, key, direction=1):
        super().sort(key=lambda d: (d.get(key) is None, d.get(key)), reverse=direction < 0)
        return self

    def limit(self, n):
        return FakeCursor(self[:n])


class _Result:
    def __init__(self, count):
        self.matched_count = count
        self.modified_count = count
        self.deleted_count = count


def _matches(doc, query):
    for k, v in (query or {}).items():
        cur = doc
        for part in k.split("."):
            cur = cur.get(part) if isinstance(cur, dict) else None
        if isinstance(v, dict):
            if "$ne" in v and cur == v["$ne"]: return False
            if "$lt" in v and not (cur is not None and cur < v["$lt"]): return False
            if "$gte" in v and not (cur is not None and cur >= v["$gte"]): return False
            if "$lte" in v and not (cur is not None and cur <= v["$lte"]): return False
        elif cur != v:
            return False
    return True


class FakeCollection:
    def __init__(self):
        self.docs = []

    def create_index(self, *args, **kwargs):
        pass

    def insert_one(self, doc):
        self.docs.append(dict(doc))

    def find_one(self, query, _fields=None):
        return next((dict(d) for d in self.docs if _matches(d, query)), None)

    def find(self, query=None, _fields=None):
        return FakeCursor([dict(d) for d in self.docs if _matches(d, query)])

    def update_one(self, query, update, upsert=False):
        for doc in self.docs:
            if _matches(doc, query):
                for key, value in update.get("$set", {}).items():
                    parts = key.split("."); cur = doc
                    for part in parts[:-1]: cur = cur.setdefault(part, {})
                    cur[parts[-1]] = value
                return _Result(1)
        if upsert:
            doc = dict(query)
            doc.update(update.get("$set", {}))
            self.docs.append(doc)
            return _Result(1)
        return _Result(0)

    def count_documents(self, query):
        return sum(1 for d in self.docs if _matches(d, query))


class FakeDb(dict):
    def __getitem__(self, name):
        return self.setdefault(name, FakeCollection())


VALID = {
    "enabled": True,
    "payment_url": "https://pay.example.com/crypto/andrea",
    "network": "Tron (TRC20)",
    "currency": "usdt",
    "address": "TXYZabc1234567890publicAddress",
    "instructions": "Indica il riferimento nella nota.",
}


@pytest.fixture()
def env():
    db = FakeDb()
    db["premium_plans"].insert_one({
        "id": "pro-mensile", "name": "Pro · Mensile", "price_cents": 649,
        "currency": "EUR", "duration_days": 30, "active": True, "order": 20,
    })
    app = FastAPI()

    def get_current_user(request: Request):
        if request.headers.get("authorization") != "Bearer user-token":
            raise HTTPException(status_code=401, detail="Non autenticato")
        return {"id": "u1", "email": "utente@example.com", "role": "user"}

    def get_current_admin(request: Request):
        if request.headers.get("authorization") != "Bearer admin-token":
            raise HTTPException(status_code=403, detail="Solo amministratori")
        return {"id": "a1", "email": "admin@example.com", "role": "superadmin"}

    premium.register(app, db, get_current_user, get_current_admin,
                     lambda *a, **k: None, None, None, lambda *a, **k: None)
    return TestClient(app, raise_server_exceptions=False), db


ADMIN = {"Authorization": "Bearer admin-token"}
USER = {"Authorization": "Bearer user-token"}


def test_permessi_rotta_admin_crypto_payment():
    # Lettura coerente con la sezione Pagamenti; modifica della destinazione
    # dei fondi riservata a superadmin/amministratore completo.
    assert required_permission("/api/admin/crypto-payment", "GET") == "payments_view"
    assert required_permission("/api/admin/crypto-payment", "PUT") == "__admin__"


def test_default_disattivo_pubblico_senza_campi(env):
    client, _ = env
    assert client.get("/api/public/crypto-payment").json() == {"enabled": False}
    plans = client.get("/api/public/plans").json()
    assert plans["crypto"] == {"enabled": False}
    # Avvio pagamento non attivo: 404 onesto, nessuna transazione.
    res = client.post("/api/payments/crypto/start", json={"plan_id": "pro-mensile"}, headers=USER)
    assert res.status_code == 404


def test_scrittura_solo_admin_e_persistente(env):
    client, db = env
    assert client.put("/api/admin/crypto-payment", json=VALID).status_code == 403
    assert client.put("/api/admin/crypto-payment", json=VALID, headers=USER).status_code == 403
    assert client.get("/api/admin/crypto-payment", headers=USER).status_code == 403

    res = client.put("/api/admin/crypto-payment", json=VALID, headers=ADMIN)
    assert res.status_code == 200, res.text
    assert res.json()["currency"] == "USDT"  # normalizzata
    saved = db["app_settings"].find_one({"key": "crypto_payment"})
    assert saved["value"]["payment_url"] == VALID["payment_url"]

    got = client.get("/api/admin/crypto-payment", headers=ADMIN).json()
    assert got["enabled"] is True and got["network"] == "Tron (TRC20)"


def test_lettura_pubblica_solo_campi_pubblici_se_attivo(env):
    client, _ = env
    client.put("/api/admin/crypto-payment", json=VALID, headers=ADMIN)
    public = client.get("/api/public/crypto-payment").json()
    assert set(premium.CRYPTO_PUBLIC_FIELDS) <= set(public)
    assert public["mode"] == "legacy_link"
    assert public["address"] == VALID["address"]
    assert client.get("/api/public/plans").json()["crypto"] == public

    # Disattivando, il pubblico non vede più link/indirizzo.
    client.put("/api/admin/crypto-payment", json={**VALID, "enabled": False}, headers=ADMIN)
    assert client.get("/api/public/crypto-payment").json() == {"enabled": False}


def test_validazione_url_https_e_campi_obbligatori(env):
    client, _ = env
    for bad in (
        {**VALID, "payment_url": "http://pay.example.com/x"},       # non https
        {**VALID, "payment_url": "javascript:alert(1)"},
        {**VALID, "payment_url": "https://user:pass@pay.example.com/x"},  # credenziali
                {**VALID, "network": ""},
        {**VALID, "address": ""},
        {**VALID, "currency": "us dt!"},
    ):
        res = client.put("/api/admin/crypto-payment", json=bad, headers=ADMIN)
        assert res.status_code == 400, (bad, res.text)
    # Disattivo si può salvare anche incompleto (bozza).
    res = client.put("/api/admin/crypto-payment",
                     json={"enabled": False, "payment_url": "", "network": "", "currency": "",
                           "address": "", "instructions": ""}, headers=ADMIN)
    assert res.status_code == 200


def test_mai_segreti_salvati(env):
    client, db = env
    # Seed phrase nell'indirizzo: rifiutata (spazi).
    res = client.put("/api/admin/crypto-payment",
                     json={**VALID, "address": "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima"},
                     headers=ADMIN)
    assert res.status_code == 400
    # Campi extra tipo chiave privata: ignorati e mai persistiti/esposti.
    res = client.put("/api/admin/crypto-payment",
                     json={**VALID, "private_key": "SEGRETO", "seed_phrase": "SEGRETO2"},
                     headers=ADMIN)
    assert res.status_code == 200
    saved = db["app_settings"].find_one({"key": "crypto_payment"})["value"]
    assert set(saved) == set(premium.CRYPTO_PUBLIC_FIELDS)
    assert "SEGRETO" not in str(saved)
    assert "SEGRETO" not in client.get("/api/public/crypto-payment").text


def test_avvio_pagamento_pending_sul_link_admin(env):
    client, db = env
    client.put("/api/admin/crypto-payment", json=VALID, headers=ADMIN)
    # Ospite: deve accedere.
    assert client.post("/api/payments/crypto/start",
                       json={"plan_id": "pro-mensile"}).status_code == 401
    res = client.post("/api/payments/crypto/start", json={"plan_id": "pro-mensile"}, headers=USER)
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["payment_url"] == VALID["payment_url"]
    assert data["amount_cents"] == 649 and data["plan_name"] == "Pro · Mensile"
    assert data["network"] == "Tron (TRC20)" and data["currency"] == "USDT"
    assert data["address"] == VALID["address"] and data["reference"]
    assert data["status"] == "pending"
    tx = db["payment_transactions"].find_one({"id": data["transaction_id"]})
    assert tx["provider"] == "crypto" and tx["status"] == "pending"
    assert tx["user_id"] == "u1" and tx["amount_cents"] == 649
    # Piano inesistente: 404.
    assert client.post("/api/payments/crypto/start",
                       json={"plan_id": "nope"}, headers=USER).status_code == 404
