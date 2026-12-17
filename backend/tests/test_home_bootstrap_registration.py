"""Regressione PR #119: la route home-bootstrap non deve rispondere 404.

La registrazione dipendeva solo da un hook indiretto; qui verifichiamo che
l'installer registri la route in modo idempotente e raggiungibile anche se
una wildcard è già presente nell'app.
"""
from datetime import datetime, timezone
from types import SimpleNamespace

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from services import home_bootstrap as home
from services.home_bootstrap_fast import install_home_bootstrap_fast


class _Collection:
    def __init__(self, doc=None):
        self.doc = doc

    def create_index(self, *args, **kwargs):
        return "key_1"

    def find_one(self, *args, **kwargs):
        return self.doc


class _Db(dict):
    def __missing__(self, key):
        return _Collection()


def _core():
    now = datetime.now(timezone.utc)
    payload = {
        "version": home.SNAPSHOT_VERSION,
        "structure": "sc-current",
        "generated_at": now.isoformat(),
        "hero": None,
        "rows": [],
        "row_count": 0,
    }
    return SimpleNamespace(
        db=_Db(home_snapshots=_Collection({"key": home.SNAPSHOT_KEY, "generated_at": now, "payload": payload}))
    )


def test_home_bootstrap_routes_registered_once_and_not_shadowed():
    app = FastAPI()

    @app.get("/api/public/{path:path}")
    async def wildcard(path: str):
        raise HTTPException(status_code=404, detail="wildcard")

    core = _core()
    assert home.install_home_bootstrap(app, core=core) is True
    assert home.install_home_bootstrap(app, core=core) is True
    assert install_home_bootstrap_fast(app, core=core) is True
    assert install_home_bootstrap_fast(app, core=core) is True

    paths = [getattr(route, "path", None) for route in app.routes]
    assert paths.count("/api/public/home-bootstrap") == 1
    assert paths.count("/api/public/home-bootstrap-fast") == 1

    with TestClient(app) as client:
        full = client.get("/api/public/home-bootstrap")
        fast = client.get("/api/public/home-bootstrap-fast")

    assert full.status_code == 200, full.text
    assert full.json()["version"] == home.SNAPSHOT_VERSION
    assert fast.status_code == 200, fast.text
    assert fast.json()["version"] == home.SNAPSHOT_VERSION
