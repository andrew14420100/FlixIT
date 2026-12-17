"""Dove Guardarlo premium module: roles, premium status + expiry job, plans, Stripe/PayPal payments,
refunds, premium pages (editable content) and admin-curated "In arrivo"."""
import os
from dotenv import load_dotenv
load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))

import uuid
import re
from urllib.parse import urlparse
import base64
import asyncio
import logging
from datetime import datetime, timezone, timedelta
from typing import Optional, List

import httpx
import stripe
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)
ctx = {}
try:
    from services import solana_crypto
except Exception:  # pragma: no cover - import diretto nei test legacy
    import solana_crypto  # type: ignore

ADMIN_ROLES = ("admin", "superadmin")
ROLES = ("user", "admin", "superadmin")
# Account del proprietario promosso a superadmin all'avvio, solo se esiste già.
# Non si crea più nessun account con una password predefinita: era scritta in questo
# repository pubblico ("Admin123!") e dava accesso da superadmin a chiunque la leggesse.
# admin@admin.com è stato tolto: senza verifica dell'email chiunque avrebbe potuto
# registrarlo e diventare superadmin al riavvio successivo.
SUPERADMIN_EMAILS = ("andcolaz@gmail.com",)
PREMIUM_CHECK_SECONDS = 600

stripe.api_key = os.environ.get("STRIPE_SECRET_KEY", "")  # solo da variabile d'ambiente
STRIPE_WEBHOOK_SECRET = os.environ.get("STRIPE_WEBHOOK_SECRET", "")
PAYPAL_BASE = "https://api-m.sandbox.paypal.com" if os.environ.get("PAYPAL_MODE", "sandbox") == "sandbox" else "https://api-m.paypal.com"

DEFAULT_PLANS = [
    {"id": "mensile", "name": "Mensile", "description": "Accesso completo alle sezioni Premium, rinnovo manuale ogni mese.", "price_cents": 499, "currency": "EUR", "interval": "month", "duration_days": 30, "badge": "", "features": ["Prime Visioni", "Cinema d'Autore", "Nessuna pubblicità"], "active": True, "order": 1},
    {"id": "annuale", "name": "Annuale", "description": "12 mesi di Premium al prezzo di 8.", "price_cents": 3999, "currency": "EUR", "interval": "year", "duration_days": 365, "badge": "Più scelto", "features": ["Tutto il piano Mensile", "Novità dopo 24 ore"], "active": True, "order": 2},
    {"id": "a-vita", "name": "A vita", "description": "Un solo pagamento, Premium per sempre.", "price_cents": 9900, "currency": "EUR", "interval": "lifetime", "duration_days": None, "badge": "Per sempre", "features": ["Tutto il piano Annuale", "Nessuna scadenza", "Badge Fondatore"], "active": True, "order": 3},
]

DEFAULT_PAGES = [
    {"id": "prime-visioni", "title": "Prime Visioni", "slug": "prime-visioni", "description": "Le uscite più attese, selezionate ogni settimana dalla redazione di doveguardarlo.", "access": "premium", "active": True, "order": 1,
     "hero": {"title": "Prime Visioni", "description": "I titoli del momento, in anteprima per gli abbonati Premium.", "image": "", "trailer_key": "", "cta_label": "Scopri la selezione", "cta_link": "#sezioni"},
     "sections": [{"id": "in-evidenza", "title": "In evidenza questa settimana", "items": []}]},
    {"id": "cinema-d-autore", "title": "Cinema d'Autore", "slug": "cinema-d-autore", "description": "Registi, classici e capolavori indipendenti scelti a mano.", "access": "premium", "active": True, "order": 2,
     "hero": {"title": "Cinema d'Autore", "description": "Un percorso curato tra i grandi maestri e le voci indipendenti del cinema.", "image": "", "trailer_key": "", "cta_label": "Inizia il percorso", "cta_link": "#sezioni"},
     "sections": [{"id": "maestri", "title": "I grandi maestri", "items": []}]},
]

DEFAULT_MENU = [
    {"id": "home", "name": "Home", "path": "/", "order": 1, "active": True},
    {"id": "cinema", "name": "Cinema", "path": "/cinema", "order": 2, "active": True},
    {"id": "serie", "name": "Serie TV", "path": "/serie", "order": 3, "active": True},
    {"id": "prime-visioni", "name": "Prime Visioni", "path": "/p/prime-visioni", "order": 4, "active": True},
    {"id": "cinema-d-autore", "name": "Cinema d'Autore", "path": "/p/cinema-d-autore", "order": 5, "active": True},
    {"id": "catalogo", "name": "Catalogo", "path": "/archivio", "order": 6, "active": True},
]


# Diciture novità (testi utente, uguali ovunque): Unlimited guarda subito,
# Base/Pro/free dopo 24 ore.
EARLY_LABEL_UNLIMITED = "Novità subito, prime 24 ore solo per te"
EARLY_LABEL_AFTER = "Novità dopo 24 ore"

# Sconto Natale SOLO sul piano da 1 mese: Base 3,99 invece di 4,99, Pro 6,49
# invece di 7,99, Unlimited 9,99 invece di 11,99. Le durate 3/6/12 mesi
# restano invariate. price_cents del mensile è già il prezzo scontato (è
# quello addebitato al checkout); compare_at_price_cents tiene l'originale
# da mostrare barrato. Le percentuali di risparmio delle durate lunghe si
# calcolano sul mensile scontato, quindi risultano più basse di prima.
CHRISTMAS_PROMO_LABEL = "Sconto Natale"
CHRISTMAS_MONTHLY_PROMO = {  # livello: (prezzo originale, prezzo Natale)
    "base": (499, 399),
    "pro": (799, 649),
    "unlimited": (1199, 999),
}

# Catalogo Premium venduto sulla pagina /premium: tre livelli x quattro durate.
# price_cents è SEMPRE il totale una tantum del periodo (checkout Stripe/PayPal),
# mai la tariffa mensile.
PLAN_CATALOG = [
    # chiave, nome, descrizione, badge, ordine, qualità, dispositivi, pubblicità,
    # download, accesso anticipato, priorità,
    # prezzi totali per durata (1, 3, 6, 12 mesi) — mensili approvati da
    # Andrea il 15 dicembre 2026: Base 4,99 €, Pro 7,99 €, Unlimited 11,99 €,
    # con Sconto Natale sul solo mensile (3,99 / 6,49 / 9,99 €).
    ("base", "Base", "L'essenziale per guardare tutto il catalogo doveguardarlo.", "", 10,
     "Fino a 720p", "1 dispositivo", "1 pubblicità a contenuto",
     "Senza download", EARLY_LABEL_AFTER, "Priorità livello 3",
     (399, 1299, 1999, 3999)),
    ("pro", "Pro", "Qualità fino a 1080p, download e nessuna pubblicità.", "Più scelto", 20,
     "Fino a 1080p", "2 dispositivi", "Senza pubblicità",
     "Download fino a 1080p", EARLY_LABEL_AFTER, "Priorità livello 2",
     (649, 1999, 3199, 6399)),
    ("unlimited", "Unlimited", "La massima libertà: streaming 4K, download fino a 2K e novità subito.", "", 30,
     "Fino a 4K", "Dispositivi illimitati", "Senza pubblicità",
     "Download fino a 2K · 4K UHD MKV con Unlimited Cinema", EARLY_LABEL_UNLIMITED, "Priorità livello 1",
     (999, 3099, 4799, 9599)),
]
PLAN_DURATIONS = [
    # chiave id, etichetta, giorni, interval, mesi
    ("mensile", "Mensile", 30, "month", 1),
    ("3-mesi", "3 mesi", 90, "custom", 3),
    ("6-mesi", "6 mesi", 180, "custom", 6),
    ("annuale", "Annuale", 365, "year", 12),
]
MONTHLY_META_PREFIX = "__monthly_price_cents="
ADDON_CINEMA_ID_PREFIX = "unlimited-cinema-"
ADDON_CINEMA_PRICE_CENTS = 5999  # una sola rata annuale: 59,99 € / 12 mesi
ADDON_CINEMA_DURATION_DAYS = 365


def is_cinema_addon_plan(plan: dict) -> bool:
    return bool(plan) and (plan.get("kind") == "addon_unlimited_cinema" or str(plan.get("id") or "").startswith(ADDON_CINEMA_ID_PREFIX))


def is_annual_cinema_addon_plan(plan: dict) -> bool:
    """Unlimited Cinema esiste solo annuale: 12 mesi, una rata, rinnovo manuale."""
    if not is_cinema_addon_plan(plan):
        return False
    return (int(plan.get("duration_days") or 0) == ADDON_CINEMA_DURATION_DAYS
            or str(plan.get("interval") or "").lower() == "year"
            or str(plan.get("id") or "") == f"{ADDON_CINEMA_ID_PREFIX}annuale"
            or "annuale" in str(plan.get("name") or "").lower())


def addon_plan_docs(ts: str) -> list:
    return [{
        "id": f"{ADDON_CINEMA_ID_PREFIX}annuale", "kind": "addon_unlimited_cinema",
        "requires_tier": "unlimited", "name": "Unlimited Cinema · Annuale",
        "description": "Opzione aggiuntiva annuale per Unlimited attivo: download 4K UHD MKV originale, qualità e audio surround migliori quando il file MKV è disponibile.",
        "price_cents": ADDON_CINEMA_PRICE_CENTS, "currency": "EUR", "interval": "year",
        "duration_days": ADDON_CINEMA_DURATION_DAYS,
        "badge": "Add-on annuale", "features": ["Richiede Unlimited attivo", "Download 4K UHD MKV originale",
        "720p, 1080p e 2K restano inclusi in Unlimited",
        "Una sola rata annuale, rinnovo manuale, nessun addebito automatico",
        f"{MONTHLY_META_PREFIX}{round(ADDON_CINEMA_PRICE_CENTS / 12)}"], "active": True,
        "compare_at_price_cents": None, "promo_label": "", "order": 40,
        "createdAt": ts, "updatedAt": ts}]


def _plan_tier(name: str):
    text = " " + "".join(c if c.isalnum() else " " for c in str(name or "").lower()) + " "
    if " unlimited " in text or " illimitato " in text:
        return "unlimited"
    if " pro " in text or " standard " in text:
        return "pro"
    if " base " in text or " basic " in text:
        return "base"
    # Piani storici senza livello nel nome (Mensile/Annuale dei DEFAULT_PLANS):
    # valgono come Base, così il seeding non crea duplicati accanto a loro.
    if " mensile " in text or " annuale " in text:
        return "base"
    return None


def _plan_duration_key(plan: dict):
    days = int(plan.get("duration_days") or 0)
    interval = str(plan.get("interval") or "").lower()
    name = str(plan.get("name") or "").lower()
    if days == 365 or interval == "year" or "annuale" in name:
        return "annuale"
    if days == 180 or "6 mesi" in name:
        return "6-mesi"
    if days == 90 or "3 mesi" in name:
        return "3-mesi"
    if days == 30 or interval == "month" or "mensile" in name:
        return "mensile"
    return None


def catalog_plan_docs(ts: str) -> list:
    docs = []
    for key, label, description, badge, order, quality, devices, ads, download, early, priority, prices in PLAN_CATALOG:
        for index, (duration_key, duration_label, days, interval, months) in enumerate(PLAN_DURATIONS):
            total = prices[index]
            promo = CHRISTMAS_MONTHLY_PROMO.get(key) if duration_key == "mensile" else None
            docs.append({
                "id": f"{key}-{duration_key}",
                "name": f"{label} · {duration_label}",
                "description": description,
                "price_cents": total,
                "currency": "EUR",
                "interval": interval,
                "duration_days": days,
                "badge": badge,
                "features": [
                    "Tutto il catalogo Film e Serie TV",
                    "I grandi titoli delle piattaforme più amate",
                    quality, devices, ads, download,
                    *([early] if early else []),
                    priority,
                    f"{MONTHLY_META_PREFIX}{round(total / months)}",
                ],
                "active": True,
                # Sconto Natale: solo mensile, prezzo barrato + badge.
                "compare_at_price_cents": promo[0] if promo else None,
                "promo_label": CHRISTMAS_PROMO_LABEL if promo else "",
                "order": order + index,
                "createdAt": ts,
                "updatedAt": ts,
            })
    return docs


_QUALITY_FEATURE = ("fino a 720p", "fino a 1080p", "fino a 4k", "fino a 2160p")
_LEGACY_SECTIONS_FEATURE = "Prime Visioni e Cinema d'Autore"
_PLATFORMS_FEATURE = "I grandi titoli delle piattaforme più amate"
# Righe di specifica riconosciute (vecchie e nuove): nei soli piani seedati
# vengono riallineate ai valori approvati. Ogni altra riga (testi liberi
# dell'admin, meta prezzo mensile) resta intatta, così come prezzo, nome,
# durata e stato attivo: le configurazioni dell'admin non si sovrascrivono.
_SPEC_PATTERNS = (
    ("quality", lambda f: f.lower() in _QUALITY_FEATURE),
    ("devices", lambda f: f.lower() in ("1 dispositivo", "2 dispositivi", "dispositivi illimitati")),
    ("ads", lambda f: f.lower() in ("1 pubblicità a contenuto", "senza pubblicità", "nessuna pubblicità")),
    ("download", lambda f: f.lower().startswith(("download", "senza download", "nessun download"))),
    ("early", lambda f: "accesso anticipato" in f.lower()
     or "novità subito" in f.lower() or "novità dopo 24 ore" in f.lower()),
    ("priority", lambda f: f.lower().startswith("priorità livello")),
)


def _spec_key(feature: str):
    for key, matches in _SPEC_PATTERNS:
        if matches(str(feature)):
            return key
    return None


def refresh_seeded_plan_features(plans, ts: str) -> int:
    """Allinea le specifiche dei soli piani seedati (id deterministici).

    Qualità/dispositivi/pubblicità/download/novità/priorità dei
    piani creati dal seeding vengono portati ai valori approvati da Andrea
    (Base 720p senza download, Pro 1080p con download 1080p, Unlimited 4K
    con download 4K e novità subito), aggiungendo le righe mancanti.
    Prezzi, nome, durata, stato attivo, meta mensile e righe libere restano
    intatti; i piani creati dall'admin (id diversi) non vengono mai toccati.
    Idempotente e sicuro a ogni avvio.
    """
    updated = 0
    for doc in catalog_plan_docs(ts):
        existing = plans.find_one({"id": doc["id"]}) if hasattr(plans, "find_one") else None
        if not existing:
            continue
        approved = {}
        for feature in doc["features"]:
            key = _spec_key(feature)
            if key:
                approved[key] = feature
        features = [str(f) for f in (existing.get("features") or [])]
        new_features = []
        seen = set()
        for feature in features:
            if feature == _LEGACY_SECTIONS_FEATURE:
                feature = _PLATFORMS_FEATURE
            key = _spec_key(feature)
            if key and key in approved:
                if key in seen:
                    continue  # niente doppioni della stessa specifica
                seen.add(key)
                new_features.append(approved[key])
            elif key:
                # Specifica non prevista per questo piano: via, non è un
                # valore approvato.
                continue
            else:
                new_features.append(feature)
        # Righe approvate mancanti: prima della meta prezzo mensile.
        missing = [approved[key] for key, _ in _SPEC_PATTERNS
                   if key in approved and key not in seen]
        if missing:
            meta_at = next((i for i, f in enumerate(new_features)
                            if f.startswith(MONTHLY_META_PREFIX)), len(new_features))
            new_features[meta_at:meta_at] = missing
        if new_features != features:
            plans.update_one({"id": doc["id"]},
                             {"$set": {"features": new_features, "updatedAt": ts}})
            updated += 1
    if updated:
        logger.info(f"premium plans refresh: {updated} piani seedati aggiornati (specifiche approvate)")
    return updated

def apply_christmas_monthly_promo(plans, ts: str) -> int:
    """Sconto Natale sui piani mensili già esistenti, senza distruggere nulla.

    Tocca solo i piani da 1 mese il cui prezzo è ancora il default noto del
    livello (Base 499, Pro 799, Unlimited 1199): li porta al prezzo Natale
    (399/649/999, quello addebitato al checkout) e registra originale
    barrato + etichetta promo. Prezzi diversi scelti dall'admin, durate
    3/6/12 mesi e piani già in promo restano intatti. Idempotente.
    """
    updated = 0
    for plan in list(plans.find({})):
        if _plan_duration_key(plan) != "mensile":
            continue
        promo = CHRISTMAS_MONTHLY_PROMO.get(_plan_tier(plan.get("name")) or "")
        if not promo:
            continue
        original, christmas = promo
        if int(plan.get("price_cents") or 0) != original:
            continue
        features = [
            f"{MONTHLY_META_PREFIX}{christmas}"
            if str(f) == f"{MONTHLY_META_PREFIX}{original}" else f
            for f in (plan.get("features") or [])
        ]
        plans.update_one({"id": plan["id"]}, {"$set": {
            "price_cents": christmas,
            "compare_at_price_cents": original,
            "promo_label": CHRISTMAS_PROMO_LABEL,
            "features": features,
            "updatedAt": ts,
        }})
        updated += 1
    if updated:
        logger.info(f"premium christmas promo: {updated} piani mensili scontati")
    return updated


def seed_premium_plans(plans, ts: str) -> int:
    """Crea i piani del catalogo mancanti, senza mai toccare quelli esistenti.

    Un piano conta come presente se esiste già un documento (anche disattivato
    dall'admin) con stesso livello e stessa durata, qualunque sia il suo id o
    prezzo: le configurazioni dell'admin non vengono sovrascritte né duplicate.
    Idempotente e sicuro a ogni avvio.
    """
    existing = set()
    for plan in plans.find({}):
        if is_cinema_addon_plan(plan):
            continue
        tier, duration_key = _plan_tier(plan.get("name")), _plan_duration_key(plan)
        if tier and duration_key:
            existing.add((tier, duration_key))
    created = 0
    for doc in catalog_plan_docs(ts):
        tier = doc["id"].rsplit("-", 1)[0] if not doc["id"].endswith("-mesi") else doc["id"].split("-")[0]
        duration_key = doc["id"][len(tier) + 1:]
        if (tier, duration_key) in existing:
            continue
        result = plans.update_one({"id": doc["id"]}, {"$setOnInsert": doc}, upsert=True)
        if getattr(result, "upserted_id", None) is not None:
            created += 1
    if created:
        logger.info(f"premium plans seeded: {created} piani del catalogo creati")
    # Migrazione Unlimited Cinema: niente più durate 1/3/6 mesi. I vecchi
    # documenti seedati vengono disattivati (non cancellati, per storico) e
    # l'annuale seedato viene allineato a 59,99 € / 365 giorni.
    for legacy_key in ("mensile", "3-mesi", "6-mesi"):
        plans.update_one({"id": f"{ADDON_CINEMA_ID_PREFIX}{legacy_key}"},
                         {"$set": {"active": False, "updatedAt": ts}})
    for doc in addon_plan_docs(ts):
        existing_addon = plans.find_one({"id": doc["id"]}) if hasattr(plans, "find_one") else None
        if existing_addon:
            aligned = {k: doc[k] for k in (
                "kind", "requires_tier", "name", "description", "price_cents",
                "currency", "interval", "duration_days", "badge", "features",
                "compare_at_price_cents", "promo_label", "order")}
            aligned["updatedAt"] = ts
            if any(existing_addon.get(k) != v for k, v in aligned.items() if k != "updatedAt"):
                plans.update_one({"id": doc["id"]}, {"$set": aligned})
        else:
            result = plans.update_one({"id": doc["id"]}, {"$setOnInsert": doc}, upsert=True)
            if getattr(result, "upserted_id", None) is not None:
                created += 1
    refresh_seeded_plan_features(plans, ts)
    apply_christmas_monthly_promo(plans, ts)
    return created


def now() -> datetime:
    return datetime.now(timezone.utc)


def now_iso() -> str:
    return now().isoformat()


def col(name):
    return ctx["db"][name]


# ---------- premium status ----------
def premium_status(user: dict) -> dict:
    p = user.get("premium") or {}
    exp = p.get("expiresAt")
    lifetime = bool(p.get("active")) and exp is None
    active = bool(p.get("active")) and (exp is None or datetime.fromisoformat(exp) > now())
    return {"active": active, "expiresAt": exp, "lifetime": lifetime, "plan_id": p.get("plan_id"), "plan_name": p.get("plan_name"), "source": p.get("source")}


def cinema_addon_status(user: dict) -> dict:
    addon = user.get("unlimited_cinema") or {}
    exp = addon.get("expiresAt")
    active = bool(addon.get("active")) and (exp is None or datetime.fromisoformat(exp) > now())
    return {"active": active, "expiresAt": exp, "plan_id": addon.get("plan_id"),
            "plan_name": addon.get("plan_name"), "source": addon.get("source")}


def has_active_unlimited(user: dict) -> bool:
    return premium_status(user)["active"] and _plan_tier((user.get("premium") or {}).get("plan_name")) == "unlimited"


def is_premium(user: dict) -> bool:
    # Admin e superadmin sono uguali: Premium illimitato senza restrizioni.
    return user.get("role") in ADMIN_ROLES or premium_status(user)["active"]


def attach_status(user: dict) -> dict:
    user["role"] = user.get("role", "user")
    user["premium"] = premium_status(user)
    user["is_premium"] = is_premium(user)
    user["is_admin"] = user["role"] in ADMIN_ROLES
    user["unlimited_cinema"] = cinema_addon_status(user)
    # Diritti effettivi del piano, calcolati server-side: il player applica
    # il tetto qualità ai livelli HLS (free/Base 720p, Pro 1080p, Unlimited
    # 4K, admin/co-admin senza limite); download e accesso anticipato
    # seguono le stesse regole (Pro download 1080p, Unlimited download 4K
    # + prime 24 ore).
    try:
        from services import devices as _device_rules
        plans = ctx["db"]["premium_plans"] if ctx.get("db") is not None else None
        user["playback_quality"] = _device_rules.playback_quality(user, plans)
        user["entitlements"] = _device_rules.plan_entitlements(user, plans)
    except Exception:
        user["playback_quality"] = None
        user["entitlements"] = None
    return user


def grant_premium(user_id: str, duration_days: Optional[int], plan: Optional[dict], source: str, transaction_id: Optional[str] = None, expires_at: Optional[str] = None):
    u = col("users").find_one({"id": user_id})
    if not u:
        return None
    if expires_at is not None:
        new_exp = expires_at
    elif duration_days is None:
        new_exp = None
    else:
        cur = premium_status(u)
        base = datetime.fromisoformat(cur["expiresAt"]) if cur["active"] and cur["expiresAt"] else now()
        new_exp = (max(base, now()) + timedelta(days=duration_days)).isoformat()
    doc = {"active": True, "expiresAt": new_exp, "plan_id": (plan or {}).get("id"), "plan_name": (plan or {}).get("name"),
           "source": source, "transaction_id": transaction_id, "activated_at": now_iso()}
    col("users").update_one({"id": user_id}, {"$set": {"premium": doc, "updatedAt": now_iso()}})
    return doc


def grant_cinema_addon(user_id: str, duration_days: Optional[int], plan: Optional[dict], source: str, transaction_id: Optional[str] = None, expires_at: Optional[str] = None):
    u = col("users").find_one({"id": user_id})
    if not u:
        return None
    if expires_at is not None:
        new_exp = expires_at
    elif duration_days is None:
        new_exp = None
    else:
        cur = cinema_addon_status(u)
        base = datetime.fromisoformat(cur["expiresAt"]) if cur["active"] and cur["expiresAt"] else now()
        new_exp = (max(base, now()) + timedelta(days=duration_days)).isoformat()
    doc = {"active": True, "expiresAt": new_exp, "plan_id": (plan or {}).get("id"),
           "plan_name": (plan or {}).get("name") or "Unlimited Cinema", "source": source,
           "transaction_id": transaction_id, "activated_at": now_iso()}
    col("users").update_one({"id": user_id}, {"$set": {"unlimited_cinema": doc, "updatedAt": now_iso()}})
    return doc


def revoke_cinema_addon(user_id: str):
    col("users").update_one({"id": user_id}, {"$set": {"unlimited_cinema.active": False,
        "unlimited_cinema.revoked_at": now_iso(), "updatedAt": now_iso()}})


def revoke_premium(user_id: str):
    col("users").update_one({"id": user_id}, {"$set": {"premium.active": False, "premium.revoked_at": now_iso(), "updatedAt": now_iso()}})


def premium_expiry_notifications_job():
    """Avvisi 7/3/1 giorni prima, una volta per scadenza/soglia."""
    sent = 0
    horizon = (now() + timedelta(days=7)).isoformat()
    q = {"premium.active": True, "premium.expiresAt": {"$ne": None, "$gte": now_iso(), "$lte": horizon}}
    for u in col("users").find(q, {"id": 1, "premium": 1}):
        premium = u.get("premium") or {}
        try:
            days = (datetime.fromisoformat(premium["expiresAt"]) - now()).total_seconds() / 86400
        except Exception:
            continue
        threshold = 1 if days <= 1 else 3 if days <= 3 else 7
        marker = f"{premium.get('expiresAt')}:{threshold}"
        if premium.get("expiry_notice_marker") == marker:
            continue
        # Non inviare soglie gia' superate in blocco: solo la piu' vicina.
        col("users").update_one({"id": u["id"]}, {"$set": {"premium.expiry_notice_marker": marker}})
        label = "domani" if threshold == 1 else f"tra {threshold} giorni"
        ctx["notify"]("user", "premium_expiring", "Il tuo Premium scade presto",
                      f"Il piano {premium.get('plan_name') or 'Premium'} scade {label}. Puoi rinnovarlo manualmente dal Premium: nessun addebito automatico.",
                      "/premium", u["id"])
        sent += 1
    return sent


def cinema_addon_expiry_notifications_job():
    sent = 0
    horizon = (now() + timedelta(days=7)).isoformat()
    q = {"unlimited_cinema.active": True, "unlimited_cinema.expiresAt": {"$ne": None, "$gte": now_iso(), "$lte": horizon}}
    for u in col("users").find(q, {"id": 1, "unlimited_cinema": 1}):
        addon = u.get("unlimited_cinema") or {}
        try:
            days = (datetime.fromisoformat(addon["expiresAt"]) - now()).total_seconds() / 86400
        except Exception:
            continue
        threshold = 1 if days <= 1 else 3 if days <= 3 else 7
        marker = f"{addon.get('expiresAt')}:{threshold}"
        if addon.get("expiry_notice_marker") == marker:
            continue
        col("users").update_one({"id": u["id"]}, {"$set": {"unlimited_cinema.expiry_notice_marker": marker}})
        label = "domani" if threshold == 1 else f"tra {threshold} giorni"
        ctx["notify"]("user", "unlimited_cinema_expiring", "Unlimited Cinema scade presto",
                      f"L'opzione download 4K UHD MKV scade {label}. Rinnovala manualmente se Unlimited è attivo: nessun addebito automatico.", "/premium", u["id"])
        sent += 1
    return sent


def expire_premium_job():
    premium_expiry_notifications_job()
    cinema_addon_expiry_notifications_job()
    try:
        for u in col("users").find({"unlimited_cinema.active": True, "unlimited_cinema.expiresAt": {"$ne": None, "$lt": now_iso()}}, {"id": 1}):
            col("users").update_one({"id": u["id"]}, {"$set": {"unlimited_cinema.active": False, "unlimited_cinema.expired_at": now_iso()}})
            ctx["notify"]("user", "unlimited_cinema_expired", "Unlimited Cinema è scaduta", "Il download 4K UHD MKV non è più attivo; Unlimited continua con download fino a 2K.", "/premium", u["id"])
    except Exception:
        pass
    # Richieste crypto scadute: mai Premium senza verifica.
    try:
        col("payment_transactions").update_many(
            {"provider": "crypto", "status": "pending", "crypto_expires_at": {"$lt": now_iso()}},
            {"$set": {"status": "expired", "updated_at": now_iso()}})
    except Exception:
        pass
    q = {"premium.active": True, "premium.expiresAt": {"$ne": None, "$lt": now_iso()}}
    expired = list(col("users").find(q, {"id": 1, "premium": 1}))
    for u in expired:
        col("users").update_one({"id": u["id"]}, {"$set": {"premium.active": False, "premium.expired_at": now_iso()}})
        ctx["notify"]("user", "premium_expired", "Il tuo Premium è scaduto", "Rinnova l'abbonamento per continuare ad accedere alle sezioni esclusive.", "/premium", u["id"])
    if expired:
        logger.info(f"premium expiry job: {len(expired)} users downgraded to free")
    return len(expired)


# ---------- seed / migration ----------
def migrate(users, admin_users, menu_items, bcrypt_mod):
    ts = now_iso()
    for a in admin_users.find({}):
        email = (a.get("email") or "").lower()
        if not email:
            continue
        u = users.find_one({"email": email})
        if not u:
            users.insert_one({"id": str(uuid.uuid4()), "email": email, "password": a["password"], "name": email.split("@")[0], "profileImage": None,
                              "role": "admin", "banned": False, "must_reset_password": False, "createdAt": a.get("createdAt") or ts, "updatedAt": ts})
        elif u.get("role", "user") not in ADMIN_ROLES:
            users.update_one({"id": u["id"]}, {"$set": {"role": "admin", "updatedAt": ts}})
    for email in SUPERADMIN_EMAILS:
        u = users.find_one({"email": email})
        if u and u.get("role") != "superadmin":
            users.update_one({"id": u["id"]}, {"$set": {"role": "superadmin", "updatedAt": ts}})
    for u in users.find({"role": "premium"}, {"id": 1}):
        users.update_one({"id": u["id"]}, {"$set": {"role": "user", "premium": {"active": True, "expiresAt": None, "source": "migration", "activated_at": ts}}})
    users.update_many({"role": {"$exists": False}}, {"$set": {"role": "user"}})
    plans = col("premium_plans")
    if plans.count_documents({}) == 0:
        plans.insert_many([{**p, "createdAt": ts, "updatedAt": ts} for p in DEFAULT_PLANS])
    seed_premium_plans(plans, ts)
    pages = col("premium_pages")
    if pages.count_documents({}) == 0:
        pages.insert_many([{**p, "createdAt": ts, "updatedAt": ts} for p in DEFAULT_PAGES])
    if menu_items.count_documents({}) == 0:
        menu_items.insert_many([{**m, "createdAt": ts, "updatedAt": ts} for m in DEFAULT_MENU])
    # La home ora è la radice del sito (doveguardarlo.eu/), non più /browse.
    menu_items.update_many({"path": {"$in": ["/browse", "/browse/"]}}, {"$set": {"path": "/", "updatedAt": ts}})
    # Nuovo nome del sito: aggiorna il testo predefinito ancora salvato nel database.
    pages.update_many({"description": "Le uscite più attese, selezionate ogni settimana dalla redazione FlixIT."},
                      {"$set": {"description": "Le uscite più attese, selezionate ogni settimana dalla redazione di doveguardarlo.", "updatedAt": ts}})


# ---------- models ----------
class PlanIn(BaseModel):
    name: str
    description: str = ""
    price_cents: int = Field(ge=50)
    currency: str = "EUR"
    interval: str = "month"  # month | year | lifetime | custom
    duration_days: Optional[int] = None
    badge: str = ""
    features: List[str] = []
    active: bool = True
    order: int = 0
    compare_at_price_cents: Optional[int] = None
    promo_label: str = ""
    kind: str = "plan"
    requires_tier: Optional[str] = None


class PremiumGrant(BaseModel):
    plan_id: Optional[str] = None
    duration_days: Optional[int] = None
    expires_at: Optional[str] = None
    lifetime: bool = False


class CheckoutIn(BaseModel):
    plan_id: str
    origin_url: str


class PageItemRef(BaseModel):
    tmdbId: int
    type: str = "movie"


class HeroIn(BaseModel):
    title: str = ""
    description: str = ""
    badge: str = ""
    image: str = ""
    trailer_key: str = ""
    autoplay_trailer: bool = True
    featured: Optional[PageItemRef] = None
    cta_label: str = ""
    cta_link: str = ""
    cta_secondary_label: str = ""
    cta_secondary_link: str = ""


class PageBlock(BaseModel):
    id: Optional[str] = None
    type: str = "carousel_backdrop"  # carousel_poster | carousel_backdrop | grid | collection | top_row | spotlight | editorial
    title: str = ""
    subtitle: str = ""
    text: str = ""
    cover_image: str = ""
    trailer_key: str = ""
    cta_label: str = ""
    cta_link: str = ""
    items: List[PageItemRef] = []


class PageIn(BaseModel):
    title: str
    slug: str
    description: str = ""
    access: str = "premium"  # premium | public
    active: bool = True
    order: int = 0
    hero: HeroIn = HeroIn()
    sections: List[PageBlock] = []


BLOCK_TYPES = ("carousel_poster", "carousel_backdrop", "grid", "collection", "top_row", "spotlight", "editorial")


class RefundIn(BaseModel):
    amount_cents: Optional[int] = None


# ---------- Pagamento in criptovalute (gestito dall'admin) ----------
# Solo dati PUBBLICI: link di pagamento del proprietario, rete, valuta,
# indirizzo pubblico di ricezione e istruzioni. Nessuna chiave privata,
# seed o segreto: campi extra inviati dal client vengono ignorati dal
# modello e mai salvati. I soldi vanno diretti al link dell'admin; il
# sito non incassa e non puo' verificare da solo la transazione on-chain,
# quindi la richiesta resta "pending" finche' l'admin non la conferma
# attivando Premium (concessione manuale esistente).
CRYPTO_SETTINGS_KEY = "crypto_payment"
CRYPTO_PUBLIC_FIELDS = ("enabled", "payment_url", "network", "currency", "address", "instructions", "cluster")


class CryptoSettingsIn(BaseModel):
    enabled: bool = False
    payment_url: str = Field(default="", max_length=500)  # facoltativo
    network: str = Field(default="", max_length=60)
    currency: str = Field(default="", max_length=20)
    address: str = Field(default="", max_length=200)
    instructions: str = Field(default="", max_length=1000)
    cluster: str = Field(default="devnet", max_length=30)


class CryptoCheckoutIn(BaseModel):
    plan_id: str
    idempotency_key: str = Field(default="", max_length=120)


class CryptoManualVerifyIn(BaseModel):
    note: str = Field(default="", max_length=500)
    signature: str = Field(default="", max_length=200)


def validate_crypto_settings(data: CryptoSettingsIn) -> dict:
    """Link facoltativo; wallet pubblico basta per Solana USDC."""
    doc = {
        "enabled": bool(data.enabled),
        "payment_url": (data.payment_url or "").strip(),
        "network": (data.network or "").strip(),
        "currency": (data.currency or "").strip().upper(),
        "address": (data.address or "").strip(),
        "instructions": (data.instructions or "").strip(),
        "cluster": solana_crypto.normalize_cluster(data.cluster, data.network),
    }
    if doc["payment_url"]:
        parsed = urlparse(doc["payment_url"])
        if parsed.scheme != "https" or not parsed.netloc or not parsed.hostname:
            raise HTTPException(status_code=400, detail="Il link di pagamento crypto deve essere un URL https valido")
        if parsed.username or parsed.password:
            raise HTTPException(status_code=400, detail="Il link di pagamento crypto non deve contenere credenziali")
        if any(ch.isspace() for ch in doc["payment_url"]):
            raise HTTPException(status_code=400, detail="Il link di pagamento crypto non deve contenere spazi")
    if doc["address"]:
        if any(ch.isspace() for ch in doc["address"]) or not re.fullmatch(r"[A-Za-z0-9:._\-]{8,200}", doc["address"]):
            raise HTTPException(status_code=400, detail="Inserisci solo l'indirizzo pubblico di ricezione (una sola stringa, senza spazi): mai chiave privata o seed phrase")
    if doc["currency"] and not re.fullmatch(r"[A-Z0-9]{2,20}", doc["currency"]):
        raise HTTPException(status_code=400, detail="Valuta crypto non valida (es. USDC, USDT, BTC, ETH)")
    solana_usdc = solana_crypto.is_solana_usdc(doc["network"], doc["currency"])
    if solana_usdc and doc["address"] and not solana_crypto.valid_solana_address(doc["address"]):
        raise HTTPException(status_code=400, detail="Indirizzo Solana non valido: controlla l'indirizzo pubblico Phantom (base58, 32 byte)")
    if doc["enabled"]:
        if solana_usdc:
            missing = [label for key, label in (("network", "rete"), ("currency", "valuta"), ("address", "indirizzo pubblico Phantom")) if not doc[key]]
        else:
            # Compatibilita' legacy: link esterno esistente, verifica manuale.
            missing = [label for key, label in (("payment_url", "link di pagamento oppure rete Solana + USDC + indirizzo Phantom"), ("network", "rete"), ("currency", "valuta"), ("address", "indirizzo pubblico")) if not doc[key]]
        if missing:
            raise HTTPException(status_code=400, detail="Per attivare il pagamento crypto servono: " + ", ".join(missing))
    return doc


def crypto_public_settings(doc: Optional[dict]) -> dict:
    """Vista pubblica senza RPC/segreti; mainnet bloccata da flag server."""
    doc = doc or {}
    if not doc.get("enabled"):
        return {"enabled": False}
    cluster = solana_crypto.normalize_cluster(doc.get("cluster", ""), doc.get("network", ""))
    solana_usdc = solana_crypto.is_solana_usdc(doc.get("network", ""), doc.get("currency", ""))
    if solana_usdc and not solana_crypto.valid_solana_address(doc.get("address", "")):
        return {"enabled": False}
    if not solana_usdc and not str(doc.get("payment_url") or "").startswith("https://"):
        return {"enabled": False}
    out = {k: doc.get(k, "" if k != "enabled" else True) for k in CRYPTO_PUBLIC_FIELDS}
    out.update({
        "cluster": cluster,
        "mode": "solana_pay" if solana_usdc else "legacy_link",
        "mint": solana_crypto.USDC_MINTS.get(cluster, "") if solana_usdc else "",
        "test_mode": bool(solana_usdc and cluster == "devnet"),
        "mainnet_enabled": solana_crypto.mainnet_enabled(),
        "real_payments_enabled": bool(solana_usdc and cluster == "mainnet-beta" and solana_crypto.mainnet_enabled()),
        "blocked_reason": ("Incassi reali mainnet disabilitati finche' requisiti fiscali, professionali e diritti sui contenuti non sono verificati."
                           if solana_usdc and cluster == "mainnet-beta" and not solana_crypto.mainnet_enabled() else ""),
        "network_fee_note": "La commissione di rete Solana e' pagata dal wallet di chi invia; gli RPC pubblici gratuiti hanno limiti di frequenza.",
    })
    return out


def public_plan(p: dict) -> dict:
    return {k: v for k, v in p.items() if k != "_id"}


def tx_public(t: dict) -> dict:
    return {k: v for k, v in t.items() if k != "_id"}


# ---------- PayPal REST ----------
async def paypal_token() -> str:
    cid, sec = os.environ.get("PAYPAL_CLIENT_ID"), os.environ.get("PAYPAL_SECRET")
    if not cid or not sec:
        raise HTTPException(status_code=503, detail="PayPal non configurato")
    auth = base64.b64encode(f"{cid}:{sec}".encode()).decode()
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.post(f"{PAYPAL_BASE}/v1/oauth2/token", data={"grant_type": "client_credentials"}, headers={"Authorization": f"Basic {auth}"})
    if r.status_code != 200:
        logger.error(f"paypal token error {r.status_code}: {r.text}")
        raise HTTPException(status_code=502, detail="PayPal non raggiungibile")
    return r.json()["access_token"]


async def paypal_call(method: str, path: str, body: Optional[dict] = None) -> dict:
    token = await paypal_token()
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.request(method, f"{PAYPAL_BASE}{path}", json=body, headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json", "Prefer": "return=representation"})
    if r.status_code >= 400:
        logger.error(f"paypal {method} {path} -> {r.status_code}: {r.text}")
        raise HTTPException(status_code=502, detail="Errore PayPal, riprova")
    return r.json() if r.content else {}


def register(app, db, get_current_user, get_current_admin, log_admin_action, fetch_tmdb_data, enrich_items, notify):
    ctx.update({"db": db, "notify": notify})
    users, plans, pages, txs = db["users"], db["premium_plans"], db["premium_pages"], db["payment_transactions"]
    txs.create_index("id", unique=True)
    txs.create_index([("user_id", 1), ("created_at", -1)])
    # Migrazioni idempotenti crypto: anti-riuso firma/reference/idempotenza.
    for keys, kwargs in (
        ("crypto_signature", {"unique": True, "sparse": True}),
        ("crypto_reference", {"unique": True, "sparse": True}),
        ([("user_id", 1), ("crypto_idempotency_key", 1)], {"unique": True, "sparse": True}),
        ([("provider", 1), ("status", 1), ("crypto_expires_at", 1)], {}),
    ):
        try:
            txs.create_index(keys, **kwargs)
        except Exception as e:
            logger.warning(f"crypto index {keys}: {e}")
    pages.create_index("slug", unique=True)
    settings = db["app_settings"]
    r = APIRouter()

    def crypto_settings_doc() -> dict:
        row = settings.find_one({"key": CRYPTO_SETTINGS_KEY}) or {}
        value = row.get("value") if isinstance(row.get("value"), dict) else {}
        doc = {k: value.get(k, False if k == "enabled" else "") for k in CRYPTO_PUBLIC_FIELDS}
        if not doc.get("cluster"):
            doc["cluster"] = solana_crypto.normalize_cluster("", doc.get("network", ""))
        return doc

    def get_plan(plan_id: str) -> dict:
        p = plans.find_one({"id": plan_id, "active": True})
        if not p:
            raise HTTPException(status_code=404, detail="Piano non trovato")
        return p

    def validate_purchase(user: dict, plan: dict):
        if is_cinema_addon_plan(plan) and not is_annual_cinema_addon_plan(plan):
            raise HTTPException(status_code=400, detail="Unlimited Cinema è disponibile solo in una rata annuale da 59,99 € per 12 mesi")
        if is_cinema_addon_plan(plan):
            if user.get("role") in ADMIN_ROLES:
                raise HTTPException(status_code=400, detail="Unlimited Cinema è già inclusa per admin e amministratore completo")
            fresh = users.find_one({"id": user["id"]}) or user
            if not has_active_unlimited(fresh):
                raise HTTPException(status_code=403, detail="Unlimited Cinema si può acquistare solo con Unlimited attivo: attiva prima Unlimited")
        return plan

    def fulfill(tx: dict):
        """Idempotent: mark paid + activate premium once."""
        res = txs.update_one({"id": tx["id"], "status": {"$ne": "paid"}}, {"$set": {"status": "paid", "paid_at": now_iso(), "updated_at": now_iso()}})
        if not res.modified_count:
            return
        plan = plans.find_one({"id": tx["plan_id"]}) or {"id": tx["plan_id"], "name": tx.get("plan_name"), "duration_days": tx.get("duration_days"), "kind": tx.get("plan_kind")}
        if is_cinema_addon_plan(plan):
            grant_cinema_addon(tx["user_id"], plan.get("duration_days"), plan, tx["provider"], tx["id"])
            notify("user", "unlimited_cinema_active", "Unlimited Cinema attiva", "Ora puoi scaricare il file 4K UHD MKV originale quando disponibile.", "/account", tx["user_id"])
        else:
            grant_premium(tx["user_id"], plan.get("duration_days"), plan, tx["provider"], tx["id"])
            notify("user", "premium_active", "Benvenuto in Premium!", f"Il piano {plan.get('name')} è attivo. Buona visione.", "/account", tx["user_id"])

    def new_tx(user: dict, plan: dict, provider: str, **extra) -> dict:
        tx = {"id": str(uuid.uuid4()), "user_id": user["id"], "user_email": user.get("email"), "plan_id": plan["id"], "plan_name": plan["name"],
              "duration_days": plan.get("duration_days"), "plan_kind": plan.get("kind", "plan"), "amount_cents": plan["price_cents"], "currency": plan.get("currency", "EUR"),
              "provider": provider, "status": "pending", "created_at": now_iso(), "updated_at": now_iso(), **extra}
        txs.insert_one(tx)
        return tx

    # ---- public: plans ----
    @r.get("/api/public/plans")
    def list_plans():
        return {"items": [public_plan(p) for p in plans.find({"active": True}).sort("order", 1)
                          if not is_cinema_addon_plan(p) or is_annual_cinema_addon_plan(p)],
                "paypal_enabled": bool(os.environ.get("PAYPAL_CLIENT_ID")), "stripe_enabled": True,
                "crypto": crypto_public_settings(crypto_settings_doc())}

    @r.get("/api/public/crypto-payment")
    def public_crypto_payment():
        return crypto_public_settings(crypto_settings_doc())

    # ---- me ----
    @r.get("/api/premium/me")
    def my_premium(user=Depends(get_current_user)):
        u = attach_status(dict(user))
        return {"role": u["role"], "premium": u["premium"], "unlimited_cinema": u.get("unlimited_cinema"), "is_premium": u["is_premium"],
                "playback_quality": u.get("playback_quality"),
                "entitlements": u.get("entitlements")}

    @r.get("/api/premium/payments")
    def my_payments(user=Depends(get_current_user)):
        return {"items": [tx_public(t) for t in txs.find({"user_id": user["id"]}).sort("created_at", -1).limit(50)]}

    # ---- Stripe ----
    @r.post("/api/payments/stripe/checkout")
    def stripe_checkout(data: CheckoutIn, user=Depends(get_current_user)):
        plan = validate_purchase(user, get_plan(data.plan_id))
        origin = data.origin_url.rstrip("/")
        tx = new_tx(user, plan, "stripe")
        kwargs = dict(
            mode="payment",
            line_items=[{"quantity": 1, "price_data": {"currency": plan.get("currency", "EUR").lower(), "unit_amount": int(plan["price_cents"]),
                         "product_data": {"name": f"doveguardarlo Premium · {plan['name']}", "tax_code": "txcd_10302000"}}}],
            success_url=f"{origin}/premium/success?session_id={{CHECKOUT_SESSION_ID}}",
            cancel_url=f"{origin}/premium/cancel",
            customer_email=user.get("email"),
            metadata={"tx_id": tx["id"], "user_id": user["id"], "plan_id": plan["id"]},
        )
        try:
            try:
                session = stripe.checkout.Session.create(**kwargs, managed_payments={"enabled": True})
            except stripe.error.InvalidRequestError as e:
                msg = (e.user_message or str(e)).lower()
                if "managed payments" in msg or "ineligible" in msg or "managed_payments" in msg:
                    try:
                        session = stripe.checkout.Session.create(**kwargs, automatic_tax={"enabled": True}, billing_address_collection="required")
                    except stripe.error.InvalidRequestError:
                        session = stripe.checkout.Session.create(**kwargs)
                else:
                    raise
        except stripe.error.StripeError as e:
            txs.update_one({"id": tx["id"]}, {"$set": {"status": "failed", "error": str(e)}})
            logger.error(f"stripe checkout error: {e}")
            raise HTTPException(status_code=502, detail="Impossibile avviare il pagamento Stripe")
        txs.update_one({"id": tx["id"]}, {"$set": {"session_id": session.id, "updated_at": now_iso()}})
        return {"checkout_url": session.url, "session_id": session.id, "tx_id": tx["id"]}

    @r.get("/api/payments/stripe/status/{session_id}")
    def stripe_status(session_id: str):
        tx = txs.find_one({"session_id": session_id})
        if not tx:
            raise HTTPException(status_code=404, detail="Transazione non trovata")
        if tx["status"] != "paid":
            try:
                s = stripe.checkout.Session.retrieve(session_id)
                if s.payment_status == "paid" or s.status == "complete":
                    txs.update_one({"id": tx["id"]}, {"$set": {"provider_payment_id": s.payment_intent}})
                    fulfill(tx)
                elif s.status == "expired":
                    txs.update_one({"id": tx["id"], "status": "pending"}, {"$set": {"status": "expired", "updated_at": now_iso()}})
            except stripe.error.StripeError as e:
                logger.warning(f"stripe status error: {e}")
            tx = txs.find_one({"session_id": session_id})
        return {"session_id": session_id, "status": tx["status"], "plan_name": tx.get("plan_name")}

    @r.post("/api/stripe/webhook")
    async def stripe_webhook(request: Request):
        payload = await request.body()
        sig = request.headers.get("stripe-signature", "")
        try:
            event = stripe.Webhook.construct_event(payload, sig, STRIPE_WEBHOOK_SECRET)
        except (stripe.error.SignatureVerificationError, ValueError):
            raise HTTPException(status_code=400, detail="Invalid signature")
        obj, t = event["data"]["object"], event["type"]
        if t in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
            tx = txs.find_one({"session_id": obj["id"]})
            if tx and obj.get("payment_status", "paid") == "paid":
                txs.update_one({"id": tx["id"]}, {"$set": {"provider_payment_id": obj.get("payment_intent")}})
                fulfill(tx)
        elif t in ("checkout.session.async_payment_failed", "checkout.session.expired"):
            txs.update_one({"session_id": obj["id"], "status": "pending"}, {"$set": {"status": "failed" if "failed" in t else "expired", "updated_at": now_iso()}})
        elif t == "charge.refunded":
            txs.update_one({"provider_payment_id": obj.get("payment_intent")}, {"$set": {"status": "refunded", "refunded_at": now_iso(), "updated_at": now_iso()}})
        return {"status": "ok"}

    # ---- PayPal ----
    @r.post("/api/payments/paypal/create-order")
    async def paypal_create(data: CheckoutIn, user=Depends(get_current_user)):
        plan = validate_purchase(user, get_plan(data.plan_id))
        origin = data.origin_url.rstrip("/")
        tx = new_tx(user, plan, "paypal")
        body = {"intent": "CAPTURE",
                "purchase_units": [{"reference_id": tx["id"], "custom_id": tx["id"], "description": f"doveguardarlo Premium · {plan['name']}",
                                    "amount": {"currency_code": plan.get("currency", "EUR"), "value": f"{plan['price_cents'] / 100:.2f}"}}],
                "payment_source": {"paypal": {"experience_context": {"user_action": "PAY_NOW", "brand_name": "doveguardarlo", "locale": "it-IT",
                                   "return_url": f"{origin}/premium/paypal-return?tx={tx['id']}", "cancel_url": f"{origin}/premium/cancel"}}}}
        try:
            order = await paypal_call("POST", "/v2/checkout/orders", body)
        except HTTPException:
            txs.update_one({"id": tx["id"]}, {"$set": {"status": "failed"}})
            raise
        approve = next((l["href"] for l in order.get("links", []) if l.get("rel") in ("payer-action", "approve")), None)
        txs.update_one({"id": tx["id"]}, {"$set": {"order_id": order["id"], "updated_at": now_iso()}})
        return {"order_id": order["id"], "approve_url": approve, "tx_id": tx["id"]}

    @r.post("/api/payments/paypal/capture/{order_id}")
    async def paypal_capture(order_id: str):
        tx = txs.find_one({"order_id": order_id})
        if not tx:
            raise HTTPException(status_code=404, detail="Transazione non trovata")
        if tx["status"] == "paid":
            return {"status": "paid", "plan_name": tx.get("plan_name")}
        result = await paypal_call("POST", f"/v2/checkout/orders/{order_id}/capture", {})
        status = result.get("status")
        if status == "COMPLETED":
            captures = ((result.get("purchase_units") or [{}])[0].get("payments") or {}).get("captures") or []
            cap_id = captures[0]["id"] if captures else None
            txs.update_one({"id": tx["id"]}, {"$set": {"provider_payment_id": cap_id, "payer_email": ((result.get("payer") or {}).get("email_address"))}})
            fulfill(tx)
            return {"status": "paid", "plan_name": tx.get("plan_name")}
        txs.update_one({"id": tx["id"]}, {"$set": {"status": "failed", "paypal_status": status, "updated_at": now_iso()}})
        return {"status": "failed", "paypal_status": status}

    # ---- crypto: Solana Pay/Phantom + legacy link ----
    def crypto_tx_public(tx: dict) -> dict:
        cfg = crypto_public_settings(crypto_settings_doc())
        return {
            "transaction_id": tx["id"], "reference": tx.get("crypto_reference") or tx["id"][:8].upper(),
            "payment_url": tx.get("crypto_payment_url") or cfg.get("payment_url", ""),
            "solana_pay_url": tx.get("crypto_solana_pay_url", ""),
            "phantom_url": tx.get("crypto_phantom_url", ""),
            "qr_svg": tx.get("crypto_qr_svg", ""),
            "network": tx.get("crypto_network", ""), "currency": tx.get("crypto_currency", ""),
            "address": tx.get("crypto_address", ""), "instructions": cfg.get("instructions", ""),
            "cluster": tx.get("crypto_cluster", ""), "mint": tx.get("crypto_mint", ""),
            "mode": tx.get("crypto_mode", "legacy_link"), "test_mode": bool(tx.get("crypto_test_mode")),
            "amount_cents": tx["amount_cents"], "currency_eur": tx.get("currency", "EUR"),
            "amount_usdc": solana_crypto.format_usdc(tx["crypto_amount_micro"]) if tx.get("crypto_amount_micro") else "",
            "amount_micro": tx.get("crypto_amount_micro"),
            "quote": tx.get("crypto_quote") or {}, "expires_at": tx.get("crypto_expires_at"),
            "plan_id": tx["plan_id"], "plan_name": tx.get("plan_name"), "status": tx["status"],
            "signature": tx.get("crypto_signature", ""), "received_micro": tx.get("crypto_received_micro"),
            "verification_reason": tx.get("crypto_verification_reason", ""),
            "network_fee_note": cfg.get("network_fee_note", ""),
        }

    @r.post("/api/payments/crypto/start")
    def crypto_start(data: CryptoCheckoutIn, user=Depends(get_current_user)):
        cfg = crypto_public_settings(crypto_settings_doc())
        if not cfg.get("enabled"):
            raise HTTPException(status_code=404, detail="Pagamento in criptovalute non attivo")
        plan = validate_purchase(user, get_plan(data.plan_id))
        idem = (data.idempotency_key or "").strip()
        if idem:
            existing = txs.find_one({"user_id": user["id"], "crypto_idempotency_key": idem})
            if existing:
                if existing.get("plan_id") != plan["id"]:
                    raise HTTPException(status_code=409, detail="Chiave di idempotenza gia' usata per un altro piano")
                return crypto_tx_public(existing)
        recent = [t for t in txs.find({"user_id": user["id"], "provider": "crypto"})
                  if t.get("created_at", "") >= (now() - timedelta(hours=1)).isoformat()]
        if len(recent) >= 10:
            raise HTTPException(status_code=429, detail="Troppe richieste crypto: riprova tra un'ora")
        if cfg.get("mode") != "solana_pay":
            tx = new_tx(user, plan, "crypto", crypto_mode="legacy_link", crypto_network=cfg["network"],
                        crypto_currency=cfg["currency"], crypto_address=cfg["address"],
                        crypto_payment_url=cfg.get("payment_url", ""),
                        crypto_idempotency_key=idem or None)
            log_admin_action("crypto_payment_started", tx["id"], {"plan_id": plan["id"], "mode": "legacy_link"})
            return crypto_tx_public(tx)
        cluster = cfg["cluster"]
        if cluster == "mainnet-beta" and not solana_crypto.mainnet_enabled():
            raise HTTPException(status_code=403, detail=cfg.get("blocked_reason") or "Incassi reali mainnet disabilitati")
        try:
            quote = solana_crypto.fetch_eur_usdc_quote()
        except Exception as e:
            logger.warning(f"crypto quote error: {e}")
            raise HTTPException(status_code=503, detail="Quotazione EUR/USDC non disponibile: riprova tra poco")
        amount_micro = solana_crypto.quote_amount_micro(plan["price_cents"], quote)
        reference = solana_crypto.new_reference()
        expires = now() + timedelta(seconds=solana_crypto.QUOTE_TTL_SECONDS)
        tx = new_tx(user, plan, "crypto", crypto_mode="solana_pay", crypto_network=cfg["network"],
                    crypto_currency="USDC", crypto_address=cfg["address"], crypto_cluster=cluster,
                    crypto_mint=cfg["mint"], crypto_reference=reference,
                    crypto_amount_micro=amount_micro, crypto_quote={k: quote[k] for k in ("eur_usd", "usdc_usd", "eur_usdc", "source", "fx_date")},
                    crypto_expires_at=expires.isoformat(), crypto_test_mode=cluster == "devnet",
                    crypto_payment_url=cfg.get("payment_url", ""), crypto_idempotency_key=idem or None,
                    crypto_verification_attempts=0)
        pay_url = solana_crypto.solana_pay_url(cfg["address"], amount_micro, cfg["mint"], reference, plan["name"], tx["id"])
        txs.update_one({"id": tx["id"]}, {"$set": {
            "crypto_solana_pay_url": pay_url,
            "crypto_phantom_url": solana_crypto.phantom_url(pay_url),
            "crypto_qr_svg": solana_crypto.qr_svg_data_uri(pay_url), "updated_at": now_iso()}})
        tx = txs.find_one({"id": tx["id"]})
        log_admin_action("crypto_payment_started", tx["id"], {"plan_id": plan["id"], "mode": "solana_pay", "cluster": cluster})
        return crypto_tx_public(tx)

    @r.get("/api/payments/crypto/{tx_id}")
    def crypto_status(tx_id: str, user=Depends(get_current_user)):
        tx = txs.find_one({"id": tx_id, "user_id": user["id"], "provider": "crypto"})
        if not tx:
            raise HTTPException(status_code=404, detail="Richiesta crypto non trovata")
        return crypto_tx_public(tx)

    @r.post("/api/payments/crypto/{tx_id}/verify")
    def crypto_verify(tx_id: str, user=Depends(get_current_user)):
        tx = txs.find_one({"id": tx_id, "user_id": user["id"], "provider": "crypto"})
        if not tx:
            raise HTTPException(status_code=404, detail="Richiesta crypto non trovata")
        if tx["status"] in ("paid", "paid_test"):
            return crypto_tx_public(tx)
        if tx.get("crypto_mode") != "solana_pay":
            raise HTTPException(status_code=400, detail="Verifica automatica disponibile solo per Solana USDC; per il link esterno serve verifica manuale admin")
        last = tx.get("crypto_last_verify_at") or ""
        if last and last > (now() - timedelta(seconds=5)).isoformat():
            raise HTTPException(status_code=429, detail="Verifica gia' in corso: attendi qualche secondo")
        txs.update_one({"id": tx_id}, {"$set": {"crypto_last_verify_at": now_iso()},
                                        "$inc": {"crypto_verification_attempts": 1}})
        expires_ts = None
        if tx.get("crypto_expires_at"):
            expires_ts = datetime.fromisoformat(tx["crypto_expires_at"]).timestamp()
        try:
            result = solana_crypto.find_and_inspect(
                tx["crypto_cluster"], recipient=tx["crypto_address"], mint=tx["crypto_mint"],
                reference=tx["crypto_reference"], required_micro=int(tx["crypto_amount_micro"]),
                expires_at_ts=expires_ts)
        except Exception as e:
            logger.warning(f"solana rpc verify error: {e}")
            raise HTTPException(status_code=503, detail="RPC Solana non raggiungibile o limite frequenza: riprova tra poco")
        state, signature = result.get("state"), result.get("signature", "")
        updates = {"crypto_received_micro": result.get("received_micro", 0),
                   "crypto_verification_reason": result.get("reason", ""), "updated_at": now_iso()}
        if signature:
            other = txs.find_one({"crypto_signature": signature, "id": {"$ne": tx_id}})
            if other:
                updates.update({"status": "duplicate", "crypto_verification_reason": "transazione gia' usata per un'altra richiesta"})
                txs.update_one({"id": tx_id}, {"$set": updates})
                return crypto_tx_public(txs.find_one({"id": tx_id}))
            updates["crypto_signature"] = signature
        if state == "paid":
            if tx.get("crypto_cluster") == "devnet" and not solana_crypto.devnet_grants_premium():
                updates.update({"status": "paid_test", "crypto_verification_reason": "Pagamento Devnet verificato: collaudo, nessun Premium reale attivato"})
                txs.update_one({"id": tx_id}, {"$set": updates})
            else:
                if tx.get("crypto_cluster") == "mainnet-beta" and not solana_crypto.mainnet_enabled():
                    updates.update({"status": "blocked_mainnet", "crypto_verification_reason": "Incassi reali mainnet disabilitati lato server"})
                    txs.update_one({"id": tx_id}, {"$set": updates})
                else:
                    txs.update_one({"id": tx_id}, {"$set": updates})
                    fulfill(txs.find_one({"id": tx_id}))
        elif state in ("underpaid", "invalid", "expired"):
            updates["status"] = state
            txs.update_one({"id": tx_id}, {"$set": updates})
        elif expires_ts and now().timestamp() > expires_ts:
            updates.update({"status": "expired", "crypto_verification_reason": "quotazione scaduta: crea una nuova richiesta"})
            txs.update_one({"id": tx_id}, {"$set": updates})
        else:
            txs.update_one({"id": tx_id}, {"$set": updates})
        return crypto_tx_public(txs.find_one({"id": tx_id}))

    @r.post("/api/admin/payments/{tx_id}/crypto-manual-verify")
    def crypto_manual_verify(tx_id: str, data: CryptoManualVerifyIn, admin=Depends(get_current_admin)):
        tx = txs.find_one({"id": tx_id, "provider": "crypto"})
        if not tx:
            raise HTTPException(status_code=404, detail="Richiesta crypto non trovata")
        if tx["status"] == "paid":
            return {"ok": True, "status": "paid"}
        if tx.get("crypto_test_mode") and not solana_crypto.devnet_grants_premium():
            raise HTTPException(status_code=400, detail="Pagamento Devnet di collaudo: non attiva Premium reale")
        signature = (data.signature or tx.get("crypto_signature") or "").strip()
        if signature and txs.find_one({"crypto_signature": signature, "id": {"$ne": tx_id}}):
            raise HTTPException(status_code=409, detail="Transazione gia' usata per un'altra richiesta")
        txs.update_one({"id": tx_id}, {"$set": {
            "crypto_signature": signature or None, "crypto_manual_verified_by": admin.get("email"),
            "crypto_manual_note": data.note, "crypto_verification_reason": "verifica manuale admin sul wallet",
            "updated_at": now_iso()}})
        fulfill(txs.find_one({"id": tx_id}))
        log_admin_action("crypto_manual_verify", tx_id, {"signature": signature})
        return {"ok": True, "status": "paid"}

    # ---- admin: impostazioni crypto ----
    @r.get("/api/admin/crypto-payment")
    def admin_crypto_settings(admin=Depends(get_current_admin)):
        doc = crypto_settings_doc()
        public = crypto_public_settings({**doc, "enabled": True}) if doc.get("address") else {}
        return {**doc, "mainnet_enabled": solana_crypto.mainnet_enabled(),
                "mint": public.get("mint", ""), "mode": public.get("mode", ""),
                "blocked_reason": public.get("blocked_reason", "")}

    @r.put("/api/admin/crypto-payment")
    def admin_crypto_settings_update(data: CryptoSettingsIn, admin=Depends(get_current_admin)):
        doc = validate_crypto_settings(data)
        settings.update_one({"key": CRYPTO_SETTINGS_KEY},
                            {"$set": {"key": CRYPTO_SETTINGS_KEY, "value": doc, "updatedAt": now_iso()}},
                            upsert=True)
        log_admin_action("crypto_settings_update", CRYPTO_SETTINGS_KEY,
                         {"enabled": doc["enabled"], "network": doc["network"], "currency": doc["currency"], "cluster": doc["cluster"]})
        return {**doc, "mainnet_enabled": solana_crypto.mainnet_enabled()}

    # ---- admin: plans ----
    @r.get("/api/admin/plans")
    def admin_plans(admin=Depends(get_current_admin)):
        return {"items": [public_plan(p) for p in plans.find({}).sort("order", 1)]}

    @r.post("/api/admin/plans")
    def admin_create_plan(data: PlanIn, admin=Depends(get_current_admin)):
        doc = {"id": str(uuid.uuid4())[:8], **data.model_dump(), "createdAt": now_iso(), "updatedAt": now_iso()}
        if is_cinema_addon_plan(doc):
            doc.update({"name": "Unlimited Cinema · Annuale", "interval": "year",
                        "duration_days": ADDON_CINEMA_DURATION_DAYS, "requires_tier": "unlimited"})
        if doc["interval"] == "lifetime":
            doc["duration_days"] = None
        plans.insert_one(doc)
        log_admin_action("plan_create", doc["id"], {"name": doc["name"]})
        return public_plan(doc)

    @r.put("/api/admin/plans/{plan_id}")
    def admin_update_plan(plan_id: str, data: PlanIn, admin=Depends(get_current_admin)):
        upd = {**data.model_dump(), "updatedAt": now_iso()}
        if is_cinema_addon_plan(upd):
            upd.update({"name": "Unlimited Cinema · Annuale", "interval": "year",
                        "duration_days": ADDON_CINEMA_DURATION_DAYS, "requires_tier": "unlimited"})
        if upd["interval"] == "lifetime":
            upd["duration_days"] = None
        if not plans.update_one({"id": plan_id}, {"$set": upd}).matched_count:
            raise HTTPException(status_code=404, detail="Piano non trovato")
        log_admin_action("plan_update", plan_id, {"name": data.name})
        return public_plan(plans.find_one({"id": plan_id}))

    @r.delete("/api/admin/plans/{plan_id}")
    def admin_delete_plan(plan_id: str, admin=Depends(get_current_admin)):
        if not plans.delete_one({"id": plan_id}).deleted_count:
            raise HTTPException(status_code=404, detail="Piano non trovato")
        log_admin_action("plan_delete", plan_id)
        return {"ok": True}

    # ---- admin: premium on users ----
    @r.post("/api/admin/users/{user_id}/premium")
    def admin_grant(user_id: str, data: PremiumGrant, admin=Depends(get_current_admin)):
        if not users.find_one({"id": user_id}):
            raise HTTPException(status_code=404, detail="Utente non trovato")
        plan = plans.find_one({"id": data.plan_id}) if data.plan_id else None
        if data.lifetime:
            doc = grant_premium(user_id, None, plan, "admin")
        elif data.expires_at:
            try:
                exp = datetime.fromisoformat(data.expires_at.replace("Z", "+00:00"))
            except ValueError:
                raise HTTPException(status_code=400, detail="Data non valida")
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            doc = grant_premium(user_id, None, plan, "admin", expires_at=exp.isoformat())
        else:
            days = data.duration_days or (plan or {}).get("duration_days")
            if days is None and plan is None:
                raise HTTPException(status_code=400, detail="Indica durata, scadenza o piano")
            doc = grant_premium(user_id, days, plan, "admin")
        notify("user", "premium_active", "Premium attivato", "L'amministratore ha attivato il tuo accesso Premium.", "/account", user_id)
        log_admin_action("premium_grant", user_id, {"expiresAt": doc.get("expiresAt")})
        return {"ok": True, "premium": premium_status(users.find_one({"id": user_id}))}

    @r.delete("/api/admin/users/{user_id}/premium")
    def admin_revoke(user_id: str, admin=Depends(get_current_admin)):
        if not users.find_one({"id": user_id}):
            raise HTTPException(status_code=404, detail="Utente non trovato")
        revoke_premium(user_id)
        notify("user", "premium_revoked", "Premium disattivato", "Il tuo accesso Premium è stato disattivato.", "/premium", user_id)
        log_admin_action("premium_revoke", user_id)
        return {"ok": True}

    @r.post("/api/admin/users/{user_id}/unlimited-cinema")
    def admin_grant_cinema(user_id: str, data: PremiumGrant, admin=Depends(get_current_admin)):
        target = users.find_one({"id": user_id})
        if not target:
            raise HTTPException(status_code=404, detail="Utente non trovato")
        if target.get("role") not in ADMIN_ROLES and not has_active_unlimited(target):
            raise HTTPException(status_code=400, detail="Unlimited Cinema richiede Unlimited attivo")
        plan = plans.find_one({"id": data.plan_id}) if data.plan_id else None
        if plan and not is_annual_cinema_addon_plan(plan):
            raise HTTPException(status_code=400, detail="Piano Unlimited Cinema non valido: solo annuale 12 mesi")
        if data.lifetime:
            doc = grant_cinema_addon(user_id, None, plan, "admin")
        elif data.expires_at:
            exp = datetime.fromisoformat(data.expires_at.replace("Z", "+00:00"))
            if exp.tzinfo is None: exp = exp.replace(tzinfo=timezone.utc)
            doc = grant_cinema_addon(user_id, None, plan, "admin", expires_at=exp.isoformat())
        else:
            days = data.duration_days or (plan or {}).get("duration_days")
            if days is None: raise HTTPException(status_code=400, detail="Indica durata, scadenza o piano Cinema")
            doc = grant_cinema_addon(user_id, days, plan, "admin")
        notify("user", "unlimited_cinema_active", "Unlimited Cinema attiva", "L'amministratore ha attivato il download 4K UHD MKV.", "/account", user_id)
        log_admin_action("unlimited_cinema_grant", user_id, {"expiresAt": doc.get("expiresAt")})
        return {"ok": True, "unlimited_cinema": cinema_addon_status(users.find_one({"id": user_id}))}

    @r.delete("/api/admin/users/{user_id}/unlimited-cinema")
    def admin_revoke_cinema(user_id: str, admin=Depends(get_current_admin)):
        if not users.find_one({"id": user_id}):
            raise HTTPException(status_code=404, detail="Utente non trovato")
        revoke_cinema_addon(user_id)
        log_admin_action("unlimited_cinema_revoke", user_id)
        return {"ok": True}

    @r.get("/api/admin/users/{user_id}/payments")
    def admin_user_payments(user_id: str, admin=Depends(get_current_admin)):
        return {"items": [tx_public(t) for t in txs.find({"user_id": user_id}).sort("created_at", -1)]}

    # ---- admin: payments + refunds ----
    @r.get("/api/admin/payments")
    def admin_payments(status: Optional[str] = None, q: Optional[str] = None, admin=Depends(get_current_admin)):
        flt = {}
        if status:
            flt["status"] = status
        if q:
            flt["$or"] = [{"user_email": {"$regex": q, "$options": "i"}}, {"id": {"$regex": q, "$options": "i"}}]
        items = [tx_public(t) for t in txs.find(flt).sort("created_at", -1).limit(300)]
        paid = list(txs.aggregate([{"$match": {"status": "paid"}}, {"$group": {"_id": None, "total": {"$sum": "$amount_cents"}, "n": {"$sum": 1}}}]))
        stats = {"revenue_cents": paid[0]["total"] if paid else 0, "paid": paid[0]["n"] if paid else 0,
                 "refunded": txs.count_documents({"status": "refunded"}), "pending": txs.count_documents({"status": "pending"})}
        return {"items": items, "stats": stats}

    @r.post("/api/admin/payments/{tx_id}/refund")
    async def admin_refund(tx_id: str, data: RefundIn, admin=Depends(get_current_admin)):
        tx = txs.find_one({"id": tx_id})
        if not tx:
            raise HTTPException(status_code=404, detail="Transazione non trovata")
        if tx["status"] != "paid":
            raise HTTPException(status_code=400, detail="Solo i pagamenti riusciti possono essere rimborsati")
        if tx.get("provider") == "crypto":
            raise HTTPException(status_code=400, detail="Pagamento crypto: rimborso manuale dal tuo wallet, non dal sito")
        if not tx.get("provider_payment_id"):
            raise HTTPException(status_code=400, detail="Riferimento pagamento del provider mancante")
        if tx["provider"] == "stripe":
            try:
                kw = {"payment_intent": tx["provider_payment_id"]}
                if data.amount_cents:
                    kw["amount"] = int(data.amount_cents)
                ref = stripe.Refund.create(**kw)
                refund_id = ref.id
            except stripe.error.StripeError as e:
                raise HTTPException(status_code=502, detail=f"Stripe: {e.user_message or str(e)}")
        else:
            body = {}
            if data.amount_cents:
                body = {"amount": {"currency_code": tx.get("currency", "EUR"), "value": f"{data.amount_cents / 100:.2f}"}}
            ref = await paypal_call("POST", f"/v2/payments/captures/{tx['provider_payment_id']}/refund", body)
            refund_id = ref.get("id")
        txs.update_one({"id": tx_id}, {"$set": {"status": "refunded", "refund_id": refund_id, "refund_amount_cents": data.amount_cents or tx["amount_cents"],
                                                "refunded_at": now_iso(), "refunded_by": admin.get("email"), "updated_at": now_iso()}})
        u = users.find_one({"id": tx["user_id"]})
        if u and (u.get("premium") or {}).get("transaction_id") == tx_id:
            revoke_premium(tx["user_id"])
        if u and (u.get("unlimited_cinema") or {}).get("transaction_id") == tx_id:
            revoke_cinema_addon(tx["user_id"])
        notify("user", "payment_refunded", "Rimborso emesso", f"Il pagamento del piano {tx.get('plan_name')} è stato rimborsato.", "/account", tx["user_id"])
        log_admin_action("payment_refund", tx_id, {"provider": tx["provider"], "refund_id": refund_id})
        return {"ok": True, "refund_id": refund_id}

    # ---- premium pages ----
    def page_public(p: dict) -> dict:
        return {k: v for k, v in p.items() if k != "_id"}

    GENRE_CACHE = {}

    async def genre_names(mt: str) -> dict:
        if mt not in GENRE_CACHE:
            d = await fetch_tmdb_data(f"/genre/{mt}/list")
            GENRE_CACHE[mt] = {g["id"]: g["name"] for g in (d or {}).get("genres", [])}
        return GENRE_CACHE[mt]

    async def trailer_key(mt: str, tmdb_id: int) -> Optional[str]:
        for params in ({}, {"language": "en-US"}):
            d = await fetch_tmdb_data(f"/{mt}/{tmdb_id}/videos", dict(params))
            vids = [v for v in (d or {}).get("results", []) if v.get("site") == "YouTube"]
            for kind in ("Trailer", "Teaser"):
                pick = next((v for v in vids if v.get("type") == kind and v.get("official")), None) or next((v for v in vids if v.get("type") == kind), None)
                if pick:
                    return pick["key"]
        return None

    async def resolve_one(it: dict, rich: bool = False) -> Optional[dict]:
        mt = "tv" if it.get("type") == "tv" else "movie"
        d = await fetch_tmdb_data(f"/{mt}/{it['tmdbId']}")
        if not d or d.get("success") is False:
            return None
        rel = d.get("release_date") or d.get("first_air_date") or ""
        out = {"tmdbId": it["tmdbId"], "type": mt, "title": d.get("title") or d.get("name"), "overview": d.get("overview"), "tagline": d.get("tagline"),
               "poster_path": d.get("poster_path"), "backdrop_path": d.get("backdrop_path"), "release_date": rel, "year": rel[:4],
               "vote_average": round(d.get("vote_average", 0) or 0, 1), "popularity": d.get("popularity", 0), "genre_ids": [g["id"] for g in d.get("genres") or []],
               "genres": [g["name"] for g in (d.get("genres") or [])][:3], "runtime": d.get("runtime"), "number_of_seasons": d.get("number_of_seasons")}
        if rich:
            out["trailer_key"] = await trailer_key(mt, it["tmdbId"])
        return out

    async def resolve_items(items: list) -> list:
        out = [x for x in await asyncio.gather(*(resolve_one(i) for i in items)) if x]
        return await enrich_items(out)

    async def resolve_block(s: dict) -> dict:
        b = {k: s.get(k, "") for k in ("id", "type", "title", "subtitle", "text", "cover_image", "trailer_key", "cta_label", "cta_link")}
        b["type"] = b["type"] or "carousel_backdrop"
        b["items"] = await resolve_items(s.get("items", []))
        if b["type"] == "spotlight" and b["items"] and not b["trailer_key"]:
            b["trailer_key"] = await trailer_key(b["items"][0]["type"], b["items"][0]["tmdbId"])
        return b

    async def resolve_hero(p: dict) -> dict:
        hero = dict(p.get("hero") or {})
        feat = hero.get("featured")
        first = next((it for s in p.get("sections", []) for it in s.get("items", [])), None)
        target = feat or first
        if target:
            info = await resolve_one(target, rich=not hero.get("trailer_key"))
            if info:
                hero["featured_info"] = info
                if not hero.get("image") and info.get("backdrop_path"):
                    hero["image"] = f"https://image.tmdb.org/t/p/original{info['backdrop_path']}"
                if not hero.get("trailer_key") and info.get("trailer_key"):
                    hero["trailer_key"] = info["trailer_key"]
                if not hero.get("title"):
                    hero["title"] = p.get("title")
        return hero

    def optional_user(request: Request) -> Optional[dict]:
        header = request.headers.get("Authorization", "")
        if not header.startswith("Bearer "):
            return None
        try:
            import jwt as _jwt
            payload = _jwt.decode(header[7:], __import__("secrets_config").require_jwt_secret(), algorithms=["HS256"])
        except Exception:
            return None
        return users.find_one({"id": payload.get("user_id")}, {"_id": 0, "password": 0})

    @r.get("/api/public/premium-pages")
    def public_pages():
        docs = pages.find({"active": True}, {"_id": 0, "sections": 0}).sort("order", 1)
        return {"items": [page_public(p) for p in docs]}

    @r.get("/api/public/premium-pages/{slug}")
    async def public_page(slug: str, request: Request):
        p = pages.find_one({"slug": slug, "active": True})
        if not p:
            raise HTTPException(status_code=404, detail="Pagina non trovata")
        user = optional_user(request)
        allowed = p.get("access") == "public" or (user is not None and is_premium(user))
        meta = {k: page_public(p).get(k) for k in ("id", "title", "slug", "description", "access")}
        meta["hero"] = await resolve_hero(p)
        if not allowed:
            return {**meta, "locked": True, "reason": "login_required" if user is None else "premium_required", "sections": []}
        sections = [await resolve_block(s) for s in p.get("sections", [])]
        return {**meta, "locked": False, "sections": sections}

    @r.get("/api/admin/premium-pages")
    async def admin_pages(admin=Depends(get_current_admin)):
        out = []
        for p in pages.find({}).sort("order", 1):
            p = page_public(p)
            for s in p.get("sections", []):
                s["type"] = s.get("type") or "carousel_backdrop"
                s["items"] = await resolve_items(s.get("items", []))
            feat = (p.get("hero") or {}).get("featured")
            if feat:
                p["hero"]["featured_info"] = await resolve_one(feat)
            out.append(p)
        return {"items": out, "block_types": BLOCK_TYPES}

    def normalize_page(data: PageIn) -> dict:
        doc = data.model_dump()
        for s in doc["sections"]:
            if s["type"] not in BLOCK_TYPES:
                raise HTTPException(status_code=400, detail=f"Tipo blocco non valido: {s['type']}")
            s["id"] = s.get("id") or str(uuid.uuid4())[:8]
        return doc

    @r.post("/api/admin/premium-pages")
    def admin_create_page(data: PageIn, admin=Depends(get_current_admin)):
        if pages.find_one({"slug": data.slug}):
            raise HTTPException(status_code=400, detail="Slug già in uso")
        doc = {"id": str(uuid.uuid4())[:8], **normalize_page(data), "createdAt": now_iso(), "updatedAt": now_iso()}
        pages.insert_one(doc)
        log_admin_action("premium_page_create", doc["id"], {"slug": doc["slug"]})
        return page_public(doc)

    @r.put("/api/admin/premium-pages/{page_id}")
    def admin_update_page(page_id: str, data: PageIn, admin=Depends(get_current_admin)):
        if pages.find_one({"slug": data.slug, "id": {"$ne": page_id}}):
            raise HTTPException(status_code=400, detail="Slug già in uso")
        upd = {**normalize_page(data), "updatedAt": now_iso()}
        if not pages.update_one({"id": page_id}, {"$set": upd}).matched_count:
            raise HTTPException(status_code=404, detail="Pagina non trovata")
        log_admin_action("premium_page_update", page_id, {"slug": data.slug})
        return page_public(pages.find_one({"id": page_id}))

    @r.delete("/api/admin/premium-pages/{page_id}")
    def admin_delete_page(page_id: str, admin=Depends(get_current_admin)):
        if not pages.delete_one({"id": page_id}).deleted_count:
            raise HTTPException(status_code=404, detail="Pagina non trovata")
        log_admin_action("premium_page_delete", page_id)
        return {"ok": True}

    app.include_router(r)

    @app.on_event("startup")
    async def _premium_expiry_loop():
        async def loop():
            while True:
                try:
                    await asyncio.to_thread(expire_premium_job)
                except Exception as e:
                    logger.warning(f"premium expiry job error: {e}")
                await asyncio.sleep(PREMIUM_CHECK_SECONDS)
        asyncio.create_task(loop())
