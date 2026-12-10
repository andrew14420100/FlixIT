"""Verifiche per il catalogo e l’inserimento manuale dei magnet."""
import hashlib

SINTEL = "08ada5a7a6183aae1e09d831df6748d566095a10"
TORRENT = b"d4:infod6:lengthi1e4:name4:demoee"
IA_HASH = hashlib.sha1(TORRENT[7:-1]).hexdigest()
UNKNOWN = "0123456789abcdef0123456789abcdef01234567"


def _body(info_hash, **extra):
    return {"media_type": "movie", "tmdb_id": 990000 + int(info_hash[:4], 16) % 9000, "title": "Prova",
            "magnet": f"magnet:?xt=urn:btih:{info_hash}&dn=prova", **extra}


def test_torrent_info_hash_di_prova():
    from torrent_archive import info_hash_of
    assert info_hash_of(TORRENT) == IA_HASH


def test_inserimento_manuale_senza_rete(api, make_user, monkeypatch):
    import torrent_sources

    def unexpected_network():
        raise AssertionError("Il salvataggio manuale non deve interrogare fonti esterne")

    monkeypatch.setattr(torrent_sources, "_client", unexpected_network)
    _, token = make_user(role="superadmin")
    created = []
    try:
        for info_hash, expected_license in [(SINTEL, "CC BY 3.0"), (UNKNOWN, "Non verificata")]:
            result = api.post("/api/admin/torrent/sources", token=token, json=_body(info_hash))
            assert result.status_code == 200, result.text
            row = result.json()
            created.append(row["id"])
            assert row["license"].startswith(expected_license)
            assert row["enabled"]

        unsafe = api.post("/api/admin/torrent/sources", token=token,
                          json=_body(UNKNOWN, torrent_url="https://example.com/demo.torrent"))
        assert unsafe.status_code == 422, unsafe.text
    finally:
        for source_id in created:
            api.request("DELETE", f"/api/admin/torrent/sources/{source_id}", token=token)


def test_le_sorgenti_esistenti_restano(core):
    import torrent_sources

    known = torrent_sources._known_open_sources()
    assert SINTEL in known
    assert any(getattr(p, "name", "") == "admin" for p in torrent_sources.PROVIDERS)
