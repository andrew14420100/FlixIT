"""Profilo utente: avatar scelti dal catalogo del sito e onboarding iniziale.

Regole (v2.48.6):
- `profileImage` contiene solo l'id di un avatar del catalogo (mai URL
  liberi): gli id storici a colori restano validi, i nuovi sono gli SVG
  originali in frontend/public/avatars (scripts/generate_profile_avatars.py).
- `profile_setup_completed` nasce False solo alla registrazione self-service:
  il frontend mostra l'onboarding «scegli nome e icona». Gli utenti già
  esistenti non hanno il campo e NON vengono mai bloccati: campo assente =
  onboarding considerato fatto (migrazione sicura, nessuna scrittura in massa).
- Il nome profilo è `name` (già usato in header/menu/admin): una sola fonte.
"""
from __future__ import annotations

import re

# Id storici (webp) già salvati sugli account esistenti.
LEGACY_AVATAR_IDS = ("red", "blue", "green", "yellow", "purple", "orange", "pink", "teal")

# Nuovi avatar originali (SVG), allineati a frontend/src/config/avatars.ts.
NEW_AVATAR_IDS = (
    # Animali
    "gufo", "coniglio", "orso", "rana", "pinguino", "leone", "tigre", "koala",
    "scimmia", "cane", "maialino", "elefante", "giraffa", "zebra", "bradipo", "procione",
    # Mare
    "polpo", "balena", "tartaruga", "squalo", "granchio", "medusa", "cavalluccio", "foca",
    # Personaggi
    "drago", "unicorno", "fantasma", "dinosauro", "mago", "supereroe", "pirata", "robot-oro",
    # Spazio
    "marziano", "cosmonauta", "pianeta", "stella", "luna", "sole", "cometa", "razzo",
)

AVATAR_IDS = LEGACY_AVATAR_IDS + NEW_AVATAR_IDS
_AVATAR_SET = frozenset(AVATAR_IDS)

PROFILE_NAME_MAX = 40


def is_valid_avatar(value) -> bool:
    """True per id del catalogo; None/'' = nessun avatar (default del sito)."""
    if value is None or value == "":
        return True
    return isinstance(value, str) and value in _AVATAR_SET


def normalize_avatar(value):
    """Id pulito da salvare, oppure None. Solleva ValueError se fuori catalogo."""
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    if not is_valid_avatar(value):
        raise ValueError("Avatar non valido")
    return value


def normalize_profile_name(value, fallback: str = "") -> str:
    """Nome profilo: niente HTML, spazi compattati, lunghezza limitata."""
    text = re.sub(r"<[^>]*>", "", str(value or ""))
    text = re.sub(r"\s+", " ", text).strip()[:PROFILE_NAME_MAX].strip()
    return text or fallback


def profile_setup_completed(user: dict) -> bool:
    """False solo per chi si è appena registrato e non ha scelto nome/icona.

    Campo assente (account creati prima di questa funzione, inviti, account
    creati da pagamenti) = True: nessuno viene rimandato all'onboarding.
    """
    if not isinstance(user, dict):
        return True
    value = user.get("profile_setup_completed")
    return True if value is None else bool(value)


def public_profile_fields(user: dict) -> dict:
    """Campi profilo da esporre nelle risposte auth (register/login/me)."""
    return {
        "name": user.get("name"),
        "profileImage": user.get("profileImage"),
        "profile_setup_completed": profile_setup_completed(user),
    }
