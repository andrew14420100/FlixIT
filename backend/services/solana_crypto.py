"""Solana Pay / Phantom USDC helpers.

Solo dati pubblici. Nessuna chiave privata: il sito genera una richiesta
Solana Pay, l'utente firma nel proprio wallet e il backend verifica la
transazione finalizzata via RPC. Gli incassi mainnet sono bloccati finche'
FLIXIT_CRYPTO_MAINNET_ENABLED non viene impostato esplicitamente lato server.
"""
from __future__ import annotations

import base64
import io
import os
import secrets
import time
from decimal import Decimal, ROUND_CEILING, InvalidOperation
from typing import Optional
from urllib.parse import quote, urlencode

import httpx

BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
BASE58_INDEX = {c: i for i, c in enumerate(BASE58_ALPHABET)}

# Mint ufficiali Circle USDC (developers.circle.com/stablecoins/usdc-contract-addresses).
USDC_MINTS = {
    "mainnet-beta": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    "devnet": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
}
# Registro predisposto per altre valute/reti: solo USDC Solana e' abilitata
# al checkout automatico; le altre configurazioni restano legacy/manuali.
SUPPORTED_ASSETS = {
    ("solana", "USDC"): {"decimals": 6, "mints": USDC_MINTS, "automatic": True},
    ("solana", "SOL"): {"decimals": 9, "mints": {}, "automatic": False},
}
RPC_DEFAULTS = {
    "mainnet-beta": "https://api.mainnet-beta.solana.com",
    "devnet": "https://api.devnet.solana.com",
}
QUOTE_TTL_SECONDS = 15 * 60
_quote_cache: dict = {}


def env_bool(name: str, default: bool = False) -> bool:
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


def mainnet_enabled() -> bool:
    """Feature flag server-side: default OFF (requisiti fiscali/diritti)."""
    return env_bool("FLIXIT_CRYPTO_MAINNET_ENABLED", False)


def devnet_grants_premium() -> bool:
    """Solo per ambienti di collaudo dedicati; mai attivo di default."""
    return env_bool("FLIXIT_CRYPTO_DEVNET_GRANTS_PREMIUM", False)


def normalize_cluster(value: str, network: str = "") -> str:
    text = f"{value or ''} {network or ''}".lower()
    if "devnet" in text or "test" in text:
        return "devnet"
    return "mainnet-beta"


def is_solana_usdc(network: str, currency: str) -> bool:
    return "solana" in (network or "").lower() and (currency or "").upper() == "USDC"


def base58_decode(value: str) -> bytes:
    if not value or any(c not in BASE58_INDEX for c in value):
        raise ValueError("base58 non valido")
    number = 0
    for char in value:
        number = number * 58 + BASE58_INDEX[char]
    raw = number.to_bytes((number.bit_length() + 7) // 8, "big") if number else b""
    leading = len(value) - len(value.lstrip("1"))
    return b"\x00" * leading + raw


def base58_encode(raw: bytes) -> str:
    if not raw:
        return ""
    number = int.from_bytes(raw, "big")
    encoded = ""
    while number:
        number, rem = divmod(number, 58)
        encoded = BASE58_ALPHABET[rem] + encoded
    leading = len(raw) - len(raw.lstrip(b"\x00"))
    return "1" * leading + encoded


def valid_solana_address(value: str) -> bool:
    try:
        return len(base58_decode((value or "").strip())) == 32
    except Exception:
        return False


def new_reference() -> str:
    """Reference Solana Pay: 32 byte casuali, base58, univoco per ordine."""
    return base58_encode(secrets.token_bytes(32))


def format_usdc(micro: int) -> str:
    text = f"{Decimal(int(micro)) / Decimal(1_000_000):.6f}"
    return text.rstrip("0").rstrip(".") or "0"


def solana_pay_url(recipient: str, amount_micro: int, mint: str, reference: str,
                   plan_name: str, tx_id: str) -> str:
    params = [
        ("amount", format_usdc(amount_micro)),
        ("spl-token", mint),
        ("reference", reference),
        ("label", "doveguardarlo.eu"),
        ("message", f"Premium {plan_name}"),
        ("memo", f"doveguardarlo:{tx_id}"),
    ]
    return f"solana:{recipient}?{urlencode(params, quote_via=quote)}"


def phantom_url(solana_url: str, ref: str = "https://doveguardarlo.eu/premium") -> str:
    """Universal link ufficiale Phantom Browse.

    Phantom non documenta un deeplink diretto per una transfer request
    Solana Pay: il pulsante apre Phantom; il QR resta la via Solana Pay
    nativa. L'URL solana: viene passato come pagina da aprire e come
    fallback testuale nel checkout.
    """
    return f"https://phantom.com/ul/browse/{quote(solana_url, safe='')}?ref={quote(ref, safe='')}"


def qr_svg_data_uri(payload: str) -> str:
    """QR SVG generato server-side con segno (open source, gia' in deps)."""
    try:
        import segno
        buffer = io.BytesIO()
        segno.make(payload, error="m").save(buffer, kind="svg", scale=6, border=2,
                                            dark="#111111", light="#ffffff")
        return "data:image/svg+xml;base64," + base64.b64encode(buffer.getvalue()).decode()
    except Exception:
        return ""


def _decimal(value) -> Decimal:
    try:
        result = Decimal(str(value))
    except (InvalidOperation, ValueError):
        raise ValueError("quotazione non valida")
    if not result.is_finite() or result <= 0:
        raise ValueError("quotazione non valida")
    return result


def fetch_eur_usdc_quote(client: Optional[httpx.Client] = None) -> dict:
    """EUR -> USDC con fonti gratuite senza chiave, cache 5 minuti.

    1) ECB daily reference EUR/USD.
    2) Coinbase spot pubblico USDC/USD per non assumere USDC = 1 USD.
    Se Coinbase non risponde si usa il solo EUR/USD dichiarandolo in
    ``source``; mai un rapporto 1:1 euro/dollaro inventato.
    """
    now = time.time()
    cached = _quote_cache.get("eur_usdc")
    if cached and now - cached["fetched_at"] < 300:
        return dict(cached)
    owns_client = client is None
    client = client or httpx.Client(timeout=8, headers={"User-Agent": "doveguardarlo.eu crypto quote"})
    try:
        fx = client.get("https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml")
        fx.raise_for_status()
        import xml.etree.ElementTree as ET
        root = ET.fromstring(fx.content)
        eur_usd = None; fx_date = ""
        for node in root.iter():
            if node.attrib.get("time"):
                fx_date = node.attrib["time"]
            if node.attrib.get("currency") == "USD":
                eur_usd = _decimal(node.attrib.get("rate"))
        if eur_usd is None:
            raise ValueError("quotazione ECB USD assente")
        usdc_usd = Decimal("1")
        source = "ECB euro reference EUR/USD"
        try:
            spot = client.get("https://api.coinbase.com/v2/prices/USDC-USD/spot")
            spot.raise_for_status()
            usdc_usd = _decimal((spot.json().get("data") or {}).get("amount"))
            source = "ECB euro reference EUR/USD + Coinbase USDC/USD"
        except Exception:
            pass
        rate = eur_usd / usdc_usd  # USDC per 1 EUR
        quote = {
            "eur_usd": str(eur_usd), "usdc_usd": str(usdc_usd),
            "eur_usdc": str(rate), "source": source, "fx_date": fx_date,
            "fetched_at": now,
        }
        _quote_cache["eur_usdc"] = quote
        return dict(quote)
    finally:
        if owns_client:
            client.close()


def quote_amount_micro(amount_cents: int, quote: dict) -> int:
    eur = Decimal(int(amount_cents)) / Decimal(100)
    micro = (eur * _decimal(quote["eur_usdc"]) * Decimal(1_000_000)).to_integral_value(
        rounding=ROUND_CEILING)
    return int(micro)


def rpc_url(cluster: str) -> str:
    env_name = "FLIXIT_SOLANA_DEVNET_RPC_URL" if cluster == "devnet" else "FLIXIT_SOLANA_MAINNET_RPC_URL"
    return os.environ.get(env_name) or RPC_DEFAULTS[cluster]


def rpc_call(cluster: str, method: str, params: list, client: Optional[httpx.Client] = None):
    owns_client = client is None
    client = client or httpx.Client(timeout=12)
    try:
        response = client.post(rpc_url(cluster), json={
            "jsonrpc": "2.0", "id": 1, "method": method, "params": params,
        })
        response.raise_for_status()
        data = response.json()
        if data.get("error"):
            raise RuntimeError(str(data["error"]))
        return data.get("result")
    finally:
        if owns_client:
            client.close()


def _account_keys(tx: dict) -> list:
    keys = (((tx.get("transaction") or {}).get("message") or {}).get("accountKeys") or [])
    out = []
    for key in keys:
        out.append(key.get("pubkey") if isinstance(key, dict) else key)
    loaded = ((tx.get("meta") or {}).get("loadedAddresses") or {})
    out.extend(loaded.get("writable") or [])
    out.extend(loaded.get("readonly") or [])
    return [str(k) for k in out if k]


def received_micro(tx: dict, recipient: str, mint: str) -> int:
    """Delta positivo del token account del destinatario per il mint dato."""
    meta = tx.get("meta") or {}
    if meta.get("err") is not None:
        return 0
    pre = {(b.get("accountIndex"), b.get("mint"), b.get("owner")):
           int(((b.get("uiTokenAmount") or {}).get("amount") or 0))
           for b in (meta.get("preTokenBalances") or [])}
    total = 0
    for balance in meta.get("postTokenBalances") or []:
        if balance.get("mint") != mint or balance.get("owner") != recipient:
            continue
        key = (balance.get("accountIndex"), balance.get("mint"), balance.get("owner"))
        after = int(((balance.get("uiTokenAmount") or {}).get("amount") or 0))
        total += max(0, after - pre.get(key, 0))
    return total


def inspect_transaction(tx: Optional[dict], *, recipient: str, mint: str,
                        reference: str, required_micro: int,
                        expires_at_ts: Optional[float] = None) -> dict:
    if not tx:
        return {"state": "not_found", "received_micro": 0}
    if (tx.get("meta") or {}).get("err") is not None:
        return {"state": "invalid", "received_micro": 0, "reason": "transazione fallita on-chain"}
    if reference not in _account_keys(tx):
        return {"state": "invalid", "received_micro": 0, "reason": "riferimento univoco assente"}
    received = received_micro(tx, recipient, mint)
    block_time = tx.get("blockTime")
    if expires_at_ts and block_time and float(block_time) > expires_at_ts:
        return {"state": "expired", "received_micro": received,
                "reason": "pagamento arrivato dopo la scadenza della quotazione"}
    if received <= 0:
        return {"state": "invalid", "received_micro": 0,
                "reason": "destinatario o mint USDC non corrispondenti"}
    if received < int(required_micro):
        return {"state": "underpaid", "received_micro": received,
                "reason": "importo inferiore a quello richiesto"}
    return {"state": "paid", "received_micro": received, "block_time": block_time}


def find_and_inspect(cluster: str, *, recipient: str, mint: str, reference: str,
                     required_micro: int, expires_at_ts: Optional[float] = None,
                     client: Optional[httpx.Client] = None) -> dict:
    """Cerca per reference e verifica solo transazioni finalized."""
    signatures = rpc_call(cluster, "getSignaturesForAddress",
                          [reference, {"commitment": "finalized", "limit": 20}], client) or []
    best = {"state": "pending", "received_micro": 0}
    for item in signatures:
        signature = item.get("signature")
        if not signature or item.get("err") is not None:
            continue
        tx = rpc_call(cluster, "getTransaction",
                      [signature, {"commitment": "finalized", "encoding": "jsonParsed",
                                   "maxSupportedTransactionVersion": 1}], client)
        result = inspect_transaction(tx, recipient=recipient, mint=mint,
                                     reference=reference, required_micro=required_micro,
                                     expires_at_ts=expires_at_ts)
        result["signature"] = signature
        if result["state"] == "paid":
            return result
        if result["received_micro"] > best["received_micro"] or best["state"] == "pending":
            best = result
    return best
