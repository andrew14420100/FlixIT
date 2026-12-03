"""
Fixture comuni dei test API di Dove Guardarlo.

I test d'integrazione avviano l'app FastAPI reale (server.app) contro un MongoDB vero:
in CI è il servizio "mongo" del workflow. Si attivano solo con DG_TEST_MONGO=1, così un
"pytest" lanciato per sbaglio contro il database di produzione non scrive nulla.
Le chiamate a TMDB sono sostituite caso per caso con risposte registrate (monkeypatch),
per avere test ripetibili che non dipendono dalla rete.
"""
import asyncio
import os
import random
import uuid
from datetime import datetime, timezone

import pytest

INTEGRATION = os.environ.get("DG_TEST_MONGO") == "1"
requires_db = pytest.mark.skipif(not INTEGRATION, reason="test d'integrazione: servono MongoDB e DG_TEST_MONGO=1")


class Api:
    """Client HTTP minimo sull'app ASGI, con un solo event loop per tutta la sessione."""

    def __init__(self, app):
        import httpx

        self.loop = asyncio.new_event_loop()
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")

    def request(self, method, url, token=None, **kwargs):
        return self.loop.run_until_complete(self.arequest(method, url, token=token, **kwargs))

    async def arequest(self, method, url, token=None, **kwargs):
        headers = dict(kwargs.pop("headers", {}) or {})
        if token:
            headers["Authorization"] = f"Bearer {token}"
        # Ogni richiesta arriva da un IP diverso, così il limite per IP non lega i test fra loro;
        # i test che lo verificano passano un IP fisso.
        headers.setdefault("cf-connecting-ip", f"10.{random.randint(0, 255)}.{random.randint(0, 255)}.{random.randint(1, 254)}")
        return await self.client.request(method, url, headers=headers, **kwargs)

    def get(self, url, **kwargs):
        return self.request("GET", url, **kwargs)

    def post(self, url, **kwargs):
        return self.request("POST", url, **kwargs)

    def close(self):
        self.loop.run_until_complete(self.client.aclose())
        self.loop.close()


@pytest.fixture(scope="session")
def core():
    if not INTEGRATION:
        pytest.skip("test d'integrazione disattivati")
    db_name = os.environ.get("DB_NAME", "")
    assert db_name.startswith("dg_ci"), "per sicurezza i test scrivono solo su un database dg_ci*"
    import server  # noqa: F401  registra tutti i moduli come in produzione
    import server_core

    # Come all'avvio reale: installa il filtro "solo titoli disponibili in Italia".
    server._install_italian()
    return server_core


@pytest.fixture(scope="session")
def api(core):
    import server

    client = Api(server.app)
    yield client
    client.close()


def unique_email(prefix="test"):
    return f"{prefix}-{uuid.uuid4().hex[:12]}@example.com"


@pytest.fixture
def make_user(core):
    """Crea un utente direttamente nel database e restituisce (utente, token)."""
    import bcrypt

    created = []

    def _make(role="user", password="password-di-test", **extra):
        now = datetime.now(timezone.utc).isoformat()
        user = {
            "id": str(uuid.uuid4()),
            "email": unique_email(role),
            "password": bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=4)).decode(),
            "name": "Test",
            "role": role,
            "banned": False,
            "must_reset_password": False,
            "createdAt": now,
            "updatedAt": now,
            **extra,
        }
        core.users.insert_one(dict(user))
        created.append(user["id"])
        return user, core.issue_user_token(user)

    yield _make
    core.users.delete_many({"id": {"$in": created}})
