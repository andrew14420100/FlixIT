"""Limite dispositivi Premium e policy pubblicità per piano.

Regole (pagina /premium, confermate da Andrea il 14 dicembre 2026):
- Base: 1 dispositivo, 1 pubblicità a contenuto.
- Pro: 2 dispositivi, nessuna pubblicità.
- Unlimited: dispositivi illimitati, nessuna pubblicità.
- Admin e co-admin (ruoli "admin"/"superadmin"): esenti da tutto.
- Utenti gratuiti: nessun limite dispositivi (comportamento attuale),
  pubblicità secondo la policy storica (2 a contenuto).

Il dispositivo è identificato da un id persistente generato dal client
(localStorage) e salvato qui solo come hash SHA-256. Il token di sessione
porta l'hash del dispositivo ("dev"): rimuovere un dispositivo dalla pagina
account invalida le sue sessioni alla richiesta successiva. I token emessi
prima di questa funzione (senza claim) restano validi fino a scadenza o
nuovo accesso, così nessuno viene buttato fuori all'improvviso.
"""
from __future__ import annotations

import hashlib
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

import premium as _premium

ADMIN_ROLES = ("admin", "superadmin")
DEVICE_LIMITS = {"base": 1, "pro": 2, "unlimited": None, "free": None}
AD_COUNTS = {"base": 1, "pro": 0, "unlimited": 0, "free": 2}
PLAN_LABELS = {"base": "Base", "pro": "Pro", "unlimited": "Unlimited", "free": "gratuito"}
STALE_AFTER_DAYS = 30
_DEVICE_ID_RE = re.compile(r"^[A-Za-z0-9._-]{8,128}$")


def is_exempt(user: Optional[dict]) -> bool:
    return bool(user) and user.get("role", "user") in ADMIN_ROLES


def plan_tier(user: Optional[dict], plans=None) -> str:
    """Livello effettivo: base/pro/unlimited, oppure free se Premium non attivo."""
    if not user or not _premium.premium_status(user)["active"]:
        return "free"
    premium = user.get("premium") or {}
    plan = None
    if plans is not None and premium.get("plan_id"):
        try:
            plan = plans.find_one({"id": premium.get("plan_id")}, {"_id": 0})
        except Exception:
            plan = None
    name = str((plan or {}).get("name") or premium.get("plan_name") or "")
    tier = _premium._plan_tier(name)
    if tier:
        return tier
    # Piano Premium senza livello riconoscibile (es. storico "A vita"):
    # non penalizzare chi ha pagato, vale come Unlimited.
    return "unlimited"


def device_limit(user: Optional[dict], plans=None) -> Optional[int]:
    if is_exempt(user):
        return None
    return DEVICE_LIMITS[plan_tier(user, plans)]


def ad_count(user: Optional[dict], plans=None) -> int:
    if is_exempt(user):
        return 0
    return AD_COUNTS[plan_tier(user, plans)]


def hash_device_id(device_id: str) -> str:
    return hashlib.sha256(str(device_id).encode()).hexdigest()


def valid_device_id(device_id: Optional[str]) -> bool:
    return bool(device_id) and bool(_DEVICE_ID_RE.match(str(device_id).strip()))


def friendly_device_name(user_agent: str, provided: str = "") -> str:
    provided = re.sub(r"[<>]", "", str(provided or "")).strip()[:80]
    if provided:
        return provided
    ua = str(user_agent or "")
    for needle, label in (
        ("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Telefono Android"),
        ("Windows", "PC Windows"), ("Macintosh", "Mac"), ("Linux", "Computer Linux"),
    ):
        if needle in ua:
            return label
    return "Dispositivo"


def _parse_dt(value):
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    except Exception:
        return None


def _active_devices(devices, user_id: str, now: datetime) -> list:
    """Dispositivi dell'utente, con rimozione di quelli inattivi da oltre 30 giorni."""
    cutoff = now - timedelta(days=STALE_AFTER_DAYS)
    rows = []
    for doc in devices.find({"user_id": user_id}):
        last_seen = _parse_dt(doc.get("last_seen_at")) or _parse_dt(doc.get("first_seen_at"))
        if last_seen and last_seen < cutoff:
            devices.delete_one({"id": doc.get("id")})
            continue
        rows.append(doc)
    rows.sort(key=lambda d: str(d.get("last_seen_at") or ""), reverse=True)
    return rows


def public_device(doc: dict, current_hash: str = "") -> dict:
    return {
        "id": doc.get("id"),
        "name": doc.get("name") or "Dispositivo",
        "first_seen_at": doc.get("first_seen_at"),
        "last_seen_at": doc.get("last_seen_at"),
        "current": bool(current_hash) and doc.get("device_hash") == current_hash,
    }


class DeviceLimitReached(Exception):
    def __init__(self, tier: str, limit: int, devices: list):
        self.tier = tier
        self.limit = limit
        self.devices = devices
        label = PLAN_LABELS.get(tier, tier)
        noun = "dispositivo" if limit == 1 else "dispositivi"
        super().__init__(
            f"Hai raggiunto il limite di dispositivi del piano {label} ({limit} {noun}). "
            "Disconnetti un altro dispositivo dalla pagina Account oppure passa a Pro/Unlimited."
        )

    def detail(self) -> dict:
        return {
            "code": "device_limit",
            "message": str(self),
            "plan": self.tier,
            "limit": self.limit,
            "devices": [public_device(d) for d in self.devices],
        }


def register_device(db, user: dict, device_id: Optional[str],
                    user_agent: str = "", device_name: str = "",
                    now: Optional[datetime] = None) -> Optional[str]:
    """Registra il dispositivo all'accesso; solleva DeviceLimitReached se oltre il limite.

    Restituisce l'hash da mettere nel token, oppure None per admin/co-admin
    e per client che non mandano un device id (vecchie versioni, bot, Studio):
    in quel caso l'accesso resta quello attuale, senza registrazione.
    Un dispositivo già registrato entra sempre, anche se l'utente è sopra il
    limite (es. dopo un downgrade): il blocco vale per i dispositivi nuovi.
    """
    if is_exempt(user) or not valid_device_id(device_id):
        return None
    now = now or datetime.now(timezone.utc)
    devices = db["user_devices"]
    try:
        devices.create_index([("user_id", 1), ("device_hash", 1)], unique=True)
    except Exception:
        pass
    device_hash = hash_device_id(str(device_id).strip())
    rows = _active_devices(devices, user["id"], now)
    existing = next((d for d in rows if d.get("device_hash") == device_hash), None)
    if existing:
        devices.update_one(
            {"id": existing["id"]},
            {"$set": {"last_seen_at": now.isoformat(),
                      "name": friendly_device_name(user_agent, device_name),
                      "user_agent": str(user_agent or "")[:300]}},
        )
        return device_hash
    check_device_allowed(db, user, device_id, rows=rows, now=now)
    devices.insert_one({
        "id": str(uuid.uuid4()),
        "user_id": user["id"],
        "device_hash": device_hash,
        "name": friendly_device_name(user_agent, device_name),
        "user_agent": str(user_agent or "")[:300],
        "first_seen_at": now.isoformat(),
        "last_seen_at": now.isoformat(),
    })
    return device_hash


def check_device_allowed(db, user: dict, device_id: Optional[str],
                         rows: Optional[list] = None,
                         now: Optional[datetime] = None) -> None:
    """Solleva DeviceLimitReached se questo dispositivo nuovo supera il limite.

    Usata anche prima di consumare un link di accesso monouso, così un
    blocco dispositivi non brucia il link.
    """
    if is_exempt(user) or not valid_device_id(device_id):
        return
    now = now or datetime.now(timezone.utc)
    if rows is None:
        rows = _active_devices(db["user_devices"], user["id"], now)
    device_hash = hash_device_id(str(device_id).strip())
    if any(d.get("device_hash") == device_hash for d in rows):
        return
    tier = plan_tier(user, db["premium_plans"])
    limit = DEVICE_LIMITS[tier]
    if limit is not None and len(rows) >= limit:
        raise DeviceLimitReached(tier, limit, rows)


def device_still_registered(db, user: dict, device_hash: Optional[str]) -> bool:
    """False solo se il token porta un dispositivo che è stato rimosso."""
    if not device_hash or is_exempt(user):
        return True
    return db["user_devices"].find_one(
        {"user_id": user["id"], "device_hash": device_hash}) is not None


def list_devices(db, user: dict, current_device_id: Optional[str] = None,
                 now: Optional[datetime] = None) -> dict:
    now = now or datetime.now(timezone.utc)
    tier = plan_tier(user, db["premium_plans"])
    current_hash = hash_device_id(str(current_device_id).strip()) if valid_device_id(current_device_id) else ""
    rows = [] if is_exempt(user) else _active_devices(db["user_devices"], user["id"], now)
    return {
        "plan": tier,
        "plan_label": PLAN_LABELS[tier],
        "limit": None if is_exempt(user) else DEVICE_LIMITS[tier],
        "exempt": is_exempt(user),
        "devices": [public_device(d, current_hash) for d in rows],
    }


def remove_device(db, user: dict, device_row_id: str) -> bool:
    result = db["user_devices"].delete_one({"id": device_row_id, "user_id": user["id"]})
    return bool(getattr(result, "deleted_count", 0))


def release_device(db, user: dict, device_id: Optional[str]) -> bool:
    """Logout: libera lo slot del dispositivo corrente."""
    if not valid_device_id(device_id):
        return False
    result = db["user_devices"].delete_one(
        {"user_id": user["id"], "device_hash": hash_device_id(str(device_id).strip())})
    return bool(getattr(result, "deleted_count", 0))
