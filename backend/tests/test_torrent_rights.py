"""Sorgenti torrent dal pannello admin: niente campo licenza, i diritti li verifica il server.

- un torrent del catalogo a licenza aperta già verificato entra con la sua licenza;
- un torrent ufficiale di Internet Archive con licenza libera entra con la licenza letta dai metadati;
- un torrent di cui il server non può verificare i diritti viene rifiutato, anche se la richiesta
  porta un campo «license» scritto a mano (ignorato).
Internet Archive è sostituito da risposte registrate: nessuna chiamata di rete.
"""
import hashlib

import httpx

SINTEL = "08ada5a7a6183aae1e09d831df6748d566095a10"
TORRENT = b"d4:infod6:lengthi1e4:name4:demoee"
IA_HASH = hashlib.sha1(TORRENT[7:-1]).hexdigest()
UNKNOWN = "0123456789abcdef0123456789abcdef01234567"


def _fake_archive(license_url):
    def handler(request: httpx.Request):
        url = str(request.url)
        if "advancedsearch" in url:
            docs = [{"identifier": "demo-item"}] if IA_HASH in url else []
            return httpx.Response(200, json={"response": {"docs": docs}})
        if url.endswith("/metadata/demo-item"):
            return httpx.Response(200, json={"metadata": {"licenseurl": license_url, "title": "Demo"},
                                             "files": [{"name": "demo-item_archive.torrent"}]})
        if url.endswith("/download/demo-item/demo-item_archive.torrent"):
            return httpx.Response(200, content=TORRENT)
        return httpx.Response(404)
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def _body(info_hash, **extra):
    return {"media_type": "movie", "tmdb_id": 990000 + int(info_hash[:4], 16) % 9000, "title": "Prova",
            "magnet": f"magnet:?xt=urn:btih:{info_hash}&dn=prova", **extra}


def test_torrent_info_hash_di_prova():
    from torrent_archive import info_hash_of
    assert info_hash_of(TORRENT) == IA_HASH


def test_sorgente_senza_licenza_verificata_dal_server(api, core, make_user, monkeypatch):
    import torrent_sources

    _, token = make_user(role="superadmin")
    col = core.db["torrent_sources"]
    created = []
    try:
        # 1. Catalogo a licenza aperta (Sintel): entra senza scrivere la licenza.
        monkeypatch.setattr(torrent_sources, "_client", lambda: _fake_archive(""))
        r = api.post("/api/admin/torrent/sources", token=token, json=_body(SINTEL, tmdb_id=45745, title="Sintel"))
        assert r.status_code == 200, r.text
        created.append(r.json()["id"])
        assert r.json()["license"].startswith("CC BY 3.0")
        assert r.json()["origin"]

        # 2. Torrent ufficiale di Internet Archive con licenza CC BY: licenza dai metadati.
        monkeypatch.setattr(torrent_sources, "_client", lambda: _fake_archive("https://creativecommons.org/licenses/by/4.0/"))
        r = api.post("/api/admin/torrent/sources", token=token, json=_body(IA_HASH))
        assert r.status_code == 200, r.text
        created.append(r.json()["id"])
        assert "creativecommons.org/licenses/by/4.0" in r.json()["license"]
        assert r.json()["origin"] == "https://archive.org/details/demo-item"

        # 3. Licenza non commerciale su Internet Archive: rifiutata.
        monkeypatch.setattr(torrent_sources, "_client", lambda: _fake_archive("https://creativecommons.org/licenses/by-nc/4.0/"))
        r = api.post("/api/admin/torrent/sources", token=token, json=_body(IA_HASH, tmdb_id=995555))
        assert r.status_code == 422, r.text

        # 4. Torrent sconosciuto con una licenza scritta a mano: il campo è ignorato, rifiutato.
        r = api.post("/api/admin/torrent/sources", token=token,
                     json=_body(UNKNOWN, license="CC BY 4.0", origin="https://example.com"))
        assert r.status_code == 422, r.text
        assert "Diritti non verificabili" in r.json()["detail"]
        assert not col.find_one({"info_hash": UNKNOWN})
    finally:
        for sid in created:
            api.request("DELETE", f"/api/admin/torrent/sources/{sid}", token=token)


def test_le_sorgenti_esistenti_restano(core):
    import torrent_sources

    known = torrent_sources._known_open_sources()
    assert SINTEL in known
    assert any(getattr(p, "name", "") == "admin" for p in torrent_sources.PROVIDERS)
