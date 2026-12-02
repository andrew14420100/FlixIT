# Test delle API admin delle sorgenti (controllo admin simulato solo nel test).
import os, sys, json
sys.path.insert(0, "/app/backend")
os.chdir("/app/backend")
from fastapi.testclient import TestClient
import server
from server_core import get_current_admin
app = server.app
app.dependency_overrides[get_current_admin] = lambda: {"email": "test-automatico", "role": "admin"}
c = TestClient(app)
MAGNET = ("magnet:?xt=urn:btih:209c8226b299b308beaf2b9cd3fb49212dbd13ec&dn=Tears+of+Steel"
          "&tr=wss%3A%2F%2Ftracker.openwebtorrent.com&ws=https%3A%2F%2Fwebtorrent.io%2Ftorrents%2F")
print("tmdb 133701:", c.get("/api/public/torrent/movie/133701").json()["sources"].__len__(), "sorgenti prima")
bad = c.post("/api/admin/torrent/sources", json={"media_type": "movie", "tmdb_id": 133701, "title": "x", "magnet": "non-valido", "license": "CC BY", "origin": "x"})
print("magnet non valido:", bad.status_code)
r = c.post("/api/admin/torrent/sources", json={
    "media_type": "movie", "tmdb_id": 133701, "title": "Tears of Steel", "magnet": MAGNET,
    "license": "CC BY 3.0 - (c) Blender Foundation", "origin": "https://webtorrent.io/free-torrents",
    "torrent_url": "https://webtorrent.io/torrents/tears-of-steel.torrent",
    "webseeds": ["https://webtorrent.io/torrents/"], "enabled": True})
print("aggiunta:", r.status_code, {k: r.json().get(k) for k in ("id", "title", "info_hash", "created_by")})
sid = r.json()["id"]
print("doppione:", c.post("/api/admin/torrent/sources", json=json.loads(r.request.content)).status_code)
print("lista:", [x["title"] for x in c.get("/api/admin/torrent/sources").json()["items"]])
pub = c.get("/api/public/torrent/movie/133701").json()["sources"]
print("pubblica:", [(s["provider"], s["title"]) for s in pub])
print("ponte .torrent:", c.get("/api/public/torrent/relay/209c8226b299b308beaf2b9cd3fb49212dbd13ec.torrent").status_code)
print("disattiva:", c.patch(f"/api/admin/torrent/sources/{sid}", json={"enabled": False}).json()["enabled"],
      "-> pubblica:", [s["provider"] for s in c.get("/api/public/torrent/movie/133701").json()["sources"]])
print("riattiva:", c.patch(f"/api/admin/torrent/sources/{sid}", json={"enabled": True}).json()["enabled"])
