"""Credenziali del backend: solo da variabili d'ambiente, mai valori di riserva nel codice.

- JWT_SECRET è obbligatoria: senza una chiave robusta il backend non parte (chiunque potrebbe
  firmare accessi validi, anche da amministratore, con una chiave nota o debole).
- TMDB_API_KEY è facoltativa per l'avvio: senza, le funzioni che usano TMDB rispondono vuote.
- Un filtro sui log cancella chiavi e token da qualsiasi messaggio (per esempio gli URL che
  httpx stampa con `api_key=` nella query).
"""
import logging
import os
import re

MIN_JWT_SECRET_LENGTH = 32
# Valori comparsi in passato nel codice o nella documentazione pubblica: mai accettabili.
_KNOWN_PUBLIC = {
    "netflix-admin-super-secret-key-2024",
    "solo-per-i-test-ci",
    "changeme", "change-me", "secret", "your-secret-key", "jwt-secret",
}


class InsecureConfiguration(RuntimeError):
    pass


def jwt_secret_problem(value: str) -> str:
    """Motivo per cui la chiave non va bene, o stringa vuota se è accettabile."""
    if not value:
        return "JWT_SECRET non è impostata"
    if value.strip() != value:
        return "JWT_SECRET contiene spazi all'inizio o alla fine"
    if value.lower() in _KNOWN_PUBLIC:
        return "JWT_SECRET è un valore pubblico già noto"
    if len(value) < MIN_JWT_SECRET_LENGTH:
        return f"JWT_SECRET deve avere almeno {MIN_JWT_SECRET_LENGTH} caratteri"
    if len(set(value)) < 12:
        return "JWT_SECRET è troppo ripetitiva: usa un valore casuale"
    return ""


def require_jwt_secret() -> str:
    """La chiave per firmare gli accessi. Se manca o è debole l'avvio si interrompe."""
    value = os.environ.get("JWT_SECRET", "")
    problem = jwt_secret_problem(value)
    if problem:
        raise InsecureConfiguration(
            f"{problem}. Imposta una chiave casuale di almeno {MIN_JWT_SECRET_LENGTH} caratteri, "
            "per esempio: python -c \"import secrets; print(secrets.token_urlsafe(64))\""
        )
    return value


def tmdb_api_key() -> str:
    return os.environ.get("TMDB_API_KEY", "").strip()


_REDACT = re.compile(
    r"(?i)((?:api_?key|apikey|access_token|token|secret|password|auth|jwt)=)[^&\s\"']+"
    r"|(Bearer\s+)[A-Za-z0-9._\-]{12,}"
    # Un JWT ovunque compaia (per esempio ?auth= degli allegati nei log di accesso).
    r"|()eyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}"
)


def redact(text: str) -> str:
    return _REDACT.sub(lambda m: (m.group(1) or m.group(2) or "") + "[nascosto]", text)


class RedactSecrets(logging.Filter):
    """Toglie chiavi e token dai messaggi di log, anche da quelli delle librerie."""

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            message = record.getMessage()
        except Exception:
            return True
        cleaned = redact(message)
        if cleaned != message:
            record.msg, record.args = cleaned, ()
        return True


_installed = False


def install_log_redaction() -> None:
    """Ogni messaggio di log, di qualsiasi libreria e verso qualsiasi destinazione, passa dal
    filtro al momento della creazione: vale anche per i gestori configurati più tardi."""
    global _installed
    if _installed:
        return
    _installed = True
    flt = RedactSecrets()
    previous = logging.getLogRecordFactory()

    def factory(*args, **kwargs):
        record = previous(*args, **kwargs)
        flt.filter(record)
        return record

    logging.setLogRecordFactory(factory)
    # Le librerie HTTP stampano l'URL di ogni richiesta: oltre al filtro, solo gli avvisi.
    logging.getLogger("httpx").setLevel(logging.WARNING)
