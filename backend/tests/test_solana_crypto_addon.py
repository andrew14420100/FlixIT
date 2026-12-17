"""Solana Pay/Phantom + Unlimited Cinema: unit/simulazioni Devnet, no denaro reale."""
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from urllib.parse import parse_qs, unquote, urlparse

import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

import premium
from services import solana_crypto as sc
from test_crypto_payments import FakeDb

WALLET = "11111111111111111111111111111111"  # system program, solo fixture base58
REF = sc.base58_encode(bytes(range(32)))

def test_base58_reference_and_solana_pay_url():
    assert sc.valid_solana_address(WALLET)
    assert not sc.valid_solana_address("not base58!")
    url = sc.solana_pay_url(WALLET, 1234567, sc.USDC_MINTS["devnet"], REF, "Unlimited Cinema", "tx1")
    parsed = urlparse(url); q = parse_qs(parsed.query)
    assert parsed.scheme == "solana" and parsed.path == WALLET
    assert q["amount"] == ["1.234567"] and q["spl-token"] == [sc.USDC_MINTS["devnet"]]
    assert q["reference"] == [REF] and "doveguardarlo" in q["label"][0]
    assert sc.qr_svg_data_uri(url).startswith("data:image/svg+xml;base64,")
    phantom = sc.phantom_url(url)
    assert phantom.startswith("https://phantom.com/ul/browse/")
    assert unquote(urlparse(phantom).path.removeprefix("/ul/browse/")) == url

def test_quote_not_one_to_one_and_ceiling():
    quote = {"eur_usdc": "1.087654"}
    assert sc.quote_amount_micro(999, quote) == 10865664  # ceil(9.99*1.087654*1e6)

def _tx(received, *, mint=None, owner=WALLET, err=None, block_time=1000, refs=(REF,)):
    mint = mint or sc.USDC_MINTS["devnet"]
    return {"blockTime": block_time, "meta": {"err": err,
      "preTokenBalances": [{"accountIndex": 1, "mint": mint, "owner": owner, "uiTokenAmount": {"amount": "0", "decimals": 6}}],
      "postTokenBalances": [{"accountIndex": 1, "mint": mint, "owner": owner, "uiTokenAmount": {"amount": str(received), "decimals": 6}}]},
      "transaction": {"message": {"accountKeys": [{"pubkey": WALLET}, *[{"pubkey": r} for r in refs]]}}}

def test_inspect_paid_underpaid_invalid_expired():
    base = dict(recipient=WALLET, mint=sc.USDC_MINTS["devnet"], reference=REF, required_micro=1000000, expires_at_ts=2000)
    assert sc.inspect_transaction(_tx(1000000), **base)["state"] == "paid"
    assert sc.inspect_transaction(_tx(999999), **base)["state"] == "underpaid"
    assert sc.inspect_transaction(_tx(1000000, mint=WALLET), **base)["state"] == "invalid"
    assert sc.inspect_transaction(_tx(1000000, owner=REF), **base)["state"] == "invalid"
    assert sc.inspect_transaction(_tx(1000000, refs=()), **base)["state"] == "invalid"
    assert sc.inspect_transaction(_tx(1000000, err={"x": 1}), **base)["state"] == "invalid"
    assert sc.inspect_transaction(_tx(1000000, block_time=3000), **base)["state"] == "expired"

@pytest.fixture()
def env(monkeypatch):
    monkeypatch.delenv("FLIXIT_CRYPTO_MAINNET_ENABLED", raising=False)
    monkeypatch.delenv("FLIXIT_CRYPTO_DEVNET_GRANTS_PREMIUM", raising=False)
    db = FakeDb()
    future = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
    db["users"].docs.extend([
      {"id": "free", "email": "free@example.com", "role": "user"},
      {"id": "unl", "email": "unl@example.com", "role": "user", "premium": {"active": True, "expiresAt": future, "plan_id": "unlimited-mensile", "plan_name": "Unlimited · Mensile"}},
    ])
    db["premium_plans"].docs.extend([
      {"id": "unlimited-mensile", "name": "Unlimited · Mensile", "price_cents": 999, "currency": "EUR", "duration_days": 30, "active": True, "order": 30},
      {"id": "unlimited-cinema-annuale", "kind": "addon_unlimited_cinema", "name": "Unlimited Cinema · Annuale", "price_cents": 5999, "currency": "EUR", "duration_days": 365, "interval": "year", "active": True, "order": 40},
      {"id": "unlimited-cinema-annuale", "kind": "addon_unlimited_cinema", "name": "Unlimited Cinema · Mensile", "price_cents": 299, "currency": "EUR", "duration_days": 30, "active": True, "order": 41},
    ])
    app = FastAPI()
    def current_user(request: Request):
        uid = request.headers.get("x-user")
        user = next((u for u in db["users"].docs if u["id"] == uid), None)
        if not user: raise HTTPException(status_code=401, detail="Non autenticato")
        return dict(user)
    def current_admin(request: Request):
        if request.headers.get("x-user") != "admin": raise HTTPException(status_code=403, detail="Solo amministratori")
        return {"id": "admin", "email": "admin@example.com", "role": "superadmin"}
    premium.register(app, db, current_user, current_admin, lambda *a, **k: None, None, None, lambda *a, **k: None)
    return TestClient(app, raise_server_exceptions=False), db

ADMIN = {"x-user": "admin"}; FREE = {"x-user": "free"}; UNL = {"x-user": "unl"}
SOLANA = {"enabled": True, "payment_url": "", "network": "Solana", "currency": "USDC", "address": WALLET, "instructions": "", "cluster": "devnet"}

def test_admin_wallet_only_and_public_blocked_mainnet(env):
    client, _ = env
    assert client.put("/api/admin/crypto-payment", json=SOLANA, headers=ADMIN).status_code == 200
    public = client.get("/api/public/crypto-payment").json()
    assert public["mode"] == "solana_pay" and public["test_mode"] is True
    assert public["mint"] == sc.USDC_MINTS["devnet"]
    mainnet = {**SOLANA, "cluster": "mainnet-beta"}
    assert client.put("/api/admin/crypto-payment", json=mainnet, headers=ADMIN).status_code == 200
    public = client.get("/api/public/crypto-payment").json()
    assert public["real_payments_enabled"] is False and "disabilitati" in public["blocked_reason"]
    start = client.post("/api/payments/crypto/start", json={"plan_id": "unlimited-mensile"}, headers=UNL)
    assert start.status_code == 403

def test_addon_requires_unlimited_and_devnet_paid_test_no_grant(env, monkeypatch):
    client, db = env
    client.put("/api/admin/crypto-payment", json=SOLANA, headers=ADMIN)
    monkeypatch.setattr(sc, "fetch_eur_usdc_quote", lambda: {"eur_usd": "1.08", "usdc_usd": "1", "eur_usdc": "1.08", "source": "test", "fx_date": "2026-12-17"})
    denied = client.post("/api/payments/crypto/start", json={"plan_id": "unlimited-cinema-annuale"}, headers=FREE)
    assert denied.status_code == 403 and "Unlimited attivo" in denied.json()["detail"]
    legacy = client.post("/api/payments/crypto/start", json={"plan_id": "unlimited-cinema-mensile"}, headers=UNL)
    assert legacy.status_code in (400, 404)  # seed disattiva il legacy; custom non annuale viene rifiutato
    public_ids = [p["id"] for p in client.get("/api/public/plans").json()["items"]]
    assert "unlimited-cinema-annuale" in public_ids
    assert "unlimited-cinema-mensile" not in public_ids
    start = client.post("/api/payments/crypto/start", json={"plan_id": "unlimited-cinema-annuale", "idempotency_key": "k1"}, headers=UNL)
    assert start.status_code == 200, start.text
    data = start.json()
    assert data["amount_usdc"] == "64.7892" and data["qr_svg"].startswith("data:image/svg+xml")
    assert data["phantom_url"].startswith("https://phantom.com/ul/browse/")
    again = client.post("/api/payments/crypto/start", json={"plan_id": "unlimited-cinema-annuale", "idempotency_key": "k1"}, headers=UNL)
    assert again.json()["transaction_id"] == data["transaction_id"]
    monkeypatch.setattr(sc, "find_and_inspect", lambda *a, **k: {"state": "paid", "signature": "sig-devnet", "received_micro": 64789200, "reason": "ok"})
    verified = client.post(f"/api/payments/crypto/{data['transaction_id']}/verify", headers=UNL)
    assert verified.json()["status"] == "paid_test"
    user = next(u for u in db["users"].docs if u["id"] == "unl")
    assert not (user.get("unlimited_cinema") or {}).get("active")

def test_manual_admin_grants_addon_only(env):
    client, db = env
    client.put("/api/admin/crypto-payment", json={**SOLANA, "network": "Tron", "currency": "USDT", "address": "TXYZabc1234567890publicAddress", "payment_url": "https://pay.example.com/x"}, headers=ADMIN)
    start = client.post("/api/payments/crypto/start", json={"plan_id": "unlimited-cinema-annuale"}, headers=UNL).json()
    res = client.post(f"/api/admin/payments/{start['transaction_id']}/crypto-manual-verify", json={"note": "visto su wallet", "signature": "sig1"}, headers=ADMIN)
    assert res.status_code == 200, res.text
    user = next(u for u in db["users"].docs if u["id"] == "unl")
    assert user["unlimited_cinema"]["active"] is True
    assert user["premium"]["plan_name"] == "Unlimited · Mensile"  # add-on non sostituisce Unlimited
