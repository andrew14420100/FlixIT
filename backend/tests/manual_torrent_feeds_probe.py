# Sonda: con la sola collezione feature_films attiva, quali film trova la ricerca automatica?
import os, sys, json
sys.path.insert(0, "/app/backend"); os.chdir("/app/backend")
from fastapi.testclient import TestClient
import server
from server_core import get_current_admin, db
server.app.dependency_overrides[get_current_admin] = lambda: {"email": "test-automatico", "role": "admin"}
c = TestClient(server.app)
feeds = c.get("/api/admin/torrent/feeds").json()["items"]
all_feed = next(f for f in feeds if f["kind"] == "ia_all")
c.patch(f"/api/admin/torrent/feeds/{all_feed['id']}", json={"enabled": False})
print("fonti attive:", [f["label"] for f in c.get("/api/admin/torrent/feeds").json()["items"] if f["enabled"]])
for tmdb_id in [int(x) for x in sys.argv[1:]]:
    src = c.get(f"/api/public/torrent/movie/{tmdb_id}").json()["sources"]
    doc = db["torrent_auto_sources"].find_one({"key": f"movie:{tmdb_id}"}, {"_id": 0, "details": 1, "feed_id": 1})
    print(tmdb_id, "->", [(s["title"], s["license"], s["origin"]) for s in src] or "nessuna", "|", json.dumps((doc or {}).get("details"), default=str)[:400])
c.patch(f"/api/admin/torrent/feeds/{all_feed['id']}", json={"enabled": True})
print("conteggio:", [(f["label"], f["titles_found"], f["enabled"]) for f in c.get("/api/admin/torrent/feeds").json()["items"]])
