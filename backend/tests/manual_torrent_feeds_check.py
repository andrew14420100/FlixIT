# Verifica delle fonti automatiche (controllo admin simulato solo in questo script).
import os, sys
sys.path.insert(0, "/app/backend"); os.chdir("/app/backend")
from fastapi.testclient import TestClient
import server
from server_core import get_current_admin
server.app.dependency_overrides[get_current_admin] = lambda: {"email": "test-automatico", "role": "admin"}
c = TestClient(server.app)
TEST_ID = int(sys.argv[1]) if len(sys.argv) > 1 else 653
feeds = c.get("/api/admin/torrent/feeds").json()["items"]
print("fonti iniziali:", [(f["label"], f["enabled"]) for f in feeds])
all_feed = next(f for f in feeds if f["kind"] == "ia_all")
print("spengo 'tutto l'archivio':", c.patch(f"/api/admin/torrent/feeds/{all_feed['id']}", json={"enabled": False}).json()["enabled"])
print(f"film {TEST_ID} senza fonti attive:", c.get(f"/api/public/torrent/movie/{TEST_ID}").json()["sources"])
print("input non valido:", c.post("/api/admin/torrent/feeds", json={"input": "https://1337x.to/home"}).status_code)
print("collezione inesistente:", c.post("/api/admin/torrent/feeds", json={"input": "collezione_che_non_esiste_flixit_xyz"}).status_code)
r = c.post("/api/admin/torrent/feeds", json={"input": "https://archive.org/details/feature_films"})
print("aggiungo feature_films:", r.status_code, r.json().get("label"))
print("doppione:", c.post("/api/admin/torrent/feeds", json={"input": "feature_films"}).status_code)
src = c.get(f"/api/public/torrent/movie/{TEST_ID}").json()["sources"]
print(f"film {TEST_ID} dopo aver aggiunto la fonte:", [(s["provider"], s["title"], s["license"], s["origin"]) for s in src])
print("conteggio:", [(f["label"], f["titles_found"]) for f in c.get("/api/admin/torrent/feeds").json()["items"]])
print("riaccendo 'tutto l'archivio':", c.patch(f"/api/admin/torrent/feeds/{all_feed['id']}", json={"enabled": True}).json()["enabled"])
print("rimozione di 'tutto l'archivio' (deve essere vietata):", c.delete(f"/api/admin/torrent/feeds/{all_feed['id']}").status_code)
