"""Limite dispositivi Premium, pubblicità e tetto qualità per piano.

Regole (pagina /premium, approvate da Andrea il 15 dicembre 2026):
- Base 4,99 €: 1 dispositivo, 1 pubblicità a contenuto, qualità fino a
  720p, niente download.
- Pro 7,99 €: 2 dispositivi, nessuna pubblicità, qualità fino a 1080p,
  download fino a 1080p.
- Unlimited 11,99 €: dispositivi illimitati, nessuna pubblicità, qualità
  fino a 4K, download fino a 4K e accesso anticipato di 24 ore.
- Admin e co-admin (ruoli "admin"/"superadmin"): esenti da tutto.
- Utenti gratuiti: nessun limite dispositivi (comportamento attuale),
  pubblicità secondo la policy storica (2 a contenuto), qualità fino a
  720p, niente download.
I contenuti sono caricati solo in 4K su Bunny Stream, che crea da solo le
rendition HLS più basse: il tetto si applica scegliendo i livelli HLS.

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
from urllib.parse import urljoin

import premium as _premium

ADMIN_ROLES = ("admin", "superadmin")
DEVICE_LIMITS = {"base": 1, "pro": 2, "unlimited": None, "free": None}
AD_COUNTS = {"base": 1, "pro": 0, "unlimited": 0, "free": 2}
# Altezza massima consentita per piano; admin/co-admin esenti (None).
QUALITY_CAPS = {"base": 720, "pro": 1080, "unlimited": 2160, "free": 720}
# Altezza massima scaricabile per piano; None = download non incluso.
# Admin/co-admin esenti (nessun tetto, vedi download_cap).
DOWNLOAD_CAPS = {"base": None, "pro": 1080, "unlimited": 1440, "free": None}
QUALITY_LABELS = {720: "720p", 1080: "1080p", 2160: "4K"}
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


def quality_cap(user: Optional[dict], plans=None) -> Optional[int]:
    """Altezza massima consentita; None = nessun limite (admin/co-admin)."""
    if is_exempt(user):
        return None
    return QUALITY_CAPS[plan_tier(user, plans)]


def cinema_addon_active(user: Optional[dict], plans=None) -> bool:
    return bool(user) and (is_exempt(user) or (plan_tier(user, plans) == "unlimited" and _premium.cinema_addon_status(user)["active"]))


def download_cap(user: Optional[dict], plans=None) -> Optional[int]:
    """Altezza massima scaricabile; None = niente download (o admin esente).

    Unlimited scarica fino a 2K; 4K UHD MKV solo con add-on Unlimited
    Cinema attivo. Admin/co-admin esenti.
    """
    if is_exempt(user):
        return None
    if cinema_addon_active(user, plans):
        return 2160
    return DOWNLOAD_CAPS[plan_tier(user, plans)]


def download_allowed(user: Optional[dict], plans=None) -> bool:
    return is_exempt(user) or DOWNLOAD_CAPS[plan_tier(user, plans)] is not None


def early_access_allowed(user: Optional[dict], plans=None) -> bool:
    """Accesso anticipato 24h: solo Unlimited e admin/co-admin."""
    return is_exempt(user) or plan_tier(user, plans) == "unlimited"


def plan_entitlements(user: Optional[dict], plans=None) -> dict:
    """Tutti i diritti del piano, calcolati server-side (fonte per la UI)."""
    exempt = is_exempt(user)
    tier = plan_tier(user, plans)
    quality = playback_quality(user, plans)
    dl_cap = None if exempt else download_cap(user, plans)
    return {
        "tier": tier,
        "plan_label": PLAN_LABELS[tier],
        "exempt": exempt,
        "quality": quality,
        "devices": None if exempt else DEVICE_LIMITS[tier],
        "ads": 0 if exempt else AD_COUNTS[tier],
        "download": {
            "allowed": exempt or dl_cap is not None,
            "max_height": dl_cap,
            "max_label": "4K UHD MKV" if exempt or dl_cap == 2160 else "2K" if dl_cap == 1440 else (
                f"{dl_cap}p" if dl_cap else None),
        },
        "early_access": exempt or tier == "unlimited",
        "unlimited_cinema": {**_premium.cinema_addon_status(user or {}),
                             "included": exempt, "eligible": tier == "unlimited"},
    }


def playback_quality(user: Optional[dict], plans=None) -> dict:
    """Tetto qualità effettivo calcolato server-side da piano/ruolo."""
    exempt = is_exempt(user)
    tier = plan_tier(user, plans)
    cap = None if exempt else QUALITY_CAPS[tier]
    dl_cap = None if exempt else download_cap(user, plans)
    return {
        "tier": tier,
        "plan_label": PLAN_LABELS[tier],
        "max_height": cap,
        "max_label": "4K UHD" if cap is None or cap == 2160 else QUALITY_LABELS.get(cap, f"{cap}p"),
        "exempt": exempt,
        "download_allowed": exempt or dl_cap is not None,
        "download_max_height": dl_cap,
        "early_access": exempt or tier == "unlimited",
    }


_RESOLUTION_RE = re.compile(r"RESOLUTION=(\d+)x(\d+)")
_URI_ATTR_RE = re.compile(r'URI="([^"]+)"')


def quality_class_height(width: int, height: int) -> int:
    """Classe equivalente 16:9 di una rendition.

    I master cinematografici sono più larghi del 16:9: 3840x1600 è 4K,
    2560x1066 è classe 1440p e 1920x800 è classe 1080p. Usare solo
    l'altezza grezza farebbe passare la classe 1440p sotto un tetto 1080p.
    """
    width = int(width or 0)
    height = int(height or 0)
    if not width:
        return height
    return max(height, round(width * 9 / 16))


def filter_master_playlist(text: str, base_url: str, cap: Optional[int],
                           force_top: bool = False) -> str:
    """Filtra le varianti di una master playlist HLS sopra il tetto.

    Per Safari/HLS nativo, dove il client non può scegliere i livelli:
    restano solo le varianti con classe qualità <= cap (URI riscritti
    assoluti, tracce audio/sottotitoli EXT-X-MEDIA conservate). Con
    ``force_top`` resta solo la migliore rendition consentita, così Safari
    parte davvero dal massimo del piano invece di scegliere da solo 1080p
    o 720p per schermo/rete. Se nessuna variante rientra nel tetto (Bunny
    non ha ancora creato quelle basse), resta la più bassa disponibile: la
    visione non si blocca mai.
    """
    lines = str(text or "").splitlines()
    variants = []  # (classe, indice riga EXT-X-STREAM-INF, indice riga URI)
    for i, line in enumerate(lines):
        if line.startswith("#EXT-X-STREAM-INF"):
            match = _RESOLUTION_RE.search(line)
            class_height = quality_class_height(
                int(match.group(1)), int(match.group(2))) if match else 0
            uri_index = next((j for j in range(i + 1, len(lines))
                              if lines[j].strip() and not lines[j].startswith("#")), None)
            variants.append((class_height, i, uri_index))
    if not variants:
        keep = None
    elif force_top:
        allowed = [v for v in variants
                   if v[0] and (not cap or v[0] <= cap + 8)]
        pool = allowed or [v for v in variants if v[0]] or variants
        top = max(v[0] for v in pool) if allowed else min(v[0] for v in pool)
        keep = {v[1] for v in pool if v[0] == top}
    elif not cap:
        keep = None  # nessun tetto: tutto resta
    else:
        allowed = [v for v in variants if v[0] and v[0] <= cap + 8]
        if allowed:
            keep = {v[1] for v in allowed}
        else:
            lowest = min((v[0] for v in variants if v[0]), default=0)
            keep = {v[1] for v in variants if v[0] == lowest} or {variants[0][1]}
    dropped = set()
    if keep is not None:
        for _class_height, tag_index, uri_index in variants:
            if tag_index not in keep:
                dropped.add(tag_index)
                if uri_index is not None:
                    dropped.add(uri_index)
    out = []
    for i, line in enumerate(lines):
        if i in dropped:
            continue
        stripped = line.strip()
        if stripped and not stripped.startswith("#"):
            out.append(urljoin(base_url, stripped))
        elif 'URI="' in line:
            out.append(_URI_ATTR_RE.sub(
                lambda m: f'URI="{urljoin(base_url, m.group(1))}"', line))
        else:
            out.append(line)
    return "\n".join(out) + "\n"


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
