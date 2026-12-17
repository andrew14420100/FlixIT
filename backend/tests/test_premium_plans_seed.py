"""Seeding idempotente del catalogo Premium e readiness Bunny (unit, senza DB)."""
from uuid import uuid4

import premium
from services import bunny_stream


class FakePlans:
    def __init__(self, docs=()):
        self.docs = [dict(d) for d in docs]

    def find(self, query=None):
        return [dict(d) for d in self.docs]

    def find_one(self, query):
        for doc in self.docs:
            if doc.get("id") == query.get("id"):
                return dict(doc)
        return None

    def update_one(self, query, update, upsert=False):
        for doc in self.docs:
            if doc.get("id") == query.get("id"):
                doc.update(update.get("$set") or {})
                return type("R", (), {"upserted_id": None, "matched_count": 1})()
        if upsert:
            doc = dict(update["$setOnInsert"])
            self.docs.append(doc)
            return type("R", (), {"upserted_id": doc["id"], "matched_count": 0})()
        return type("R", (), {"upserted_id": None, "matched_count": 0})()


def test_seed_creates_full_catalog_once():
    plans = FakePlans()
    assert premium.seed_premium_plans(plans, "2026-12-13T00:00:00+00:00") == 13
    assert premium.seed_premium_plans(plans, "2026-12-13T00:00:00+00:00") == 0
    assert len(plans.docs) == 13
    by_id = {d["id"]: d for d in plans.docs}
    # price_cents è il totale del periodo, non la tariffa mensile.
    # Sconto Natale solo sul mensile: 3,99/6,49/9,99 invece di
    # 4,99/7,99/11,99 (barrato in compare_at_price_cents); 3/6/12 invariati.
    assert by_id["base-mensile"]["price_cents"] == 399
    assert by_id["base-mensile"]["compare_at_price_cents"] == 499
    assert by_id["base-mensile"]["promo_label"] == "Sconto Natale"
    assert by_id["base-3-mesi"]["price_cents"] == 1299
    assert by_id["base-6-mesi"]["price_cents"] == 1999
    assert by_id["base-annuale"]["price_cents"] == 3999
    assert by_id["pro-mensile"]["price_cents"] == 649
    assert by_id["pro-mensile"]["compare_at_price_cents"] == 799
    assert by_id["pro-annuale"]["price_cents"] == 6399
    assert by_id["unlimited-mensile"]["price_cents"] == 999
    assert by_id["unlimited-mensile"]["compare_at_price_cents"] == 1199
    assert by_id["unlimited-annuale"]["price_cents"] == 9599
    for plan_id in ("base-3-mesi", "base-6-mesi", "base-annuale",
                    "pro-3-mesi", "unlimited-6-mesi"):
        assert by_id[plan_id]["compare_at_price_cents"] is None
        assert by_id[plan_id]["promo_label"] == ""
    assert by_id["pro-3-mesi"]["duration_days"] == 90
    assert by_id["pro-3-mesi"]["name"] == "Pro · 3 mesi"
    assert any(f.startswith("__monthly_price_cents=") for f in by_id["pro-3-mesi"]["features"])
    # Specifiche approvate: Base 720p senza download, Pro 1080p + download
    # 1080p, Unlimited streaming 4K + download 2K + Cinema MKV + novità subito.
    assert "Fino a 720p" in by_id["base-mensile"]["features"]
    assert "Senza download" in by_id["base-mensile"]["features"]
    assert "Fino a 1080p" in by_id["pro-mensile"]["features"]
    assert "Download fino a 1080p" in by_id["pro-mensile"]["features"]
    assert "Fino a 4K" in by_id["unlimited-mensile"]["features"]
    assert "Download fino a 2K · 4K UHD MKV con Unlimited Cinema" in by_id["unlimited-mensile"]["features"]
    assert "Novità subito, prime 24 ore solo per te" in by_id["unlimited-mensile"]["features"]
    assert "Novità dopo 24 ore" in by_id["base-mensile"]["features"]
    assert "Novità dopo 24 ore" in by_id["pro-mensile"]["features"]


def test_seed_never_overwrites_or_duplicates_admin_plans():
    existing = [
        # Base già configurato dall'admin (anche con id/prezzo diversi).
        {"id": "abc123", "name": "Base · Mensile", "price_cents": 599, "duration_days": 30, "active": True},
        {"id": "def456", "name": "Base · 6 mesi", "price_cents": 1999, "duration_days": 180, "active": True},
        {"id": "ghi789", "name": "Base · Annuale", "price_cents": 3999, "duration_days": 365, "active": True},
        # Piano disattivato dall'admin: non va ricreato attivo accanto.
        {"id": "jkl012", "name": "Pro · Mensile", "price_cents": 999, "duration_days": 30, "active": False},
    ]
    plans = FakePlans(existing)
    created = premium.seed_premium_plans(plans, "2026-12-13T00:00:00+00:00")
    assert created == 9  # Base 3 mesi, Pro 3/6/12, Unlimited x4, Cinema annuale
    by_id = {d["id"]: d for d in plans.docs}
    assert by_id["abc123"]["price_cents"] == 599
    assert "base-mensile" not in by_id and "pro-mensile" not in by_id
    assert premium.seed_premium_plans(plans, "2026-12-13T00:00:00+00:00") == 0


def test_refresh_updates_only_seeded_plan_specs():
    # Piani seedati dalla v2.27.0 con le vecchie specifiche + un piano admin.
    seeded = [
        {"id": "base-mensile", "name": "Base · Mensile", "price_cents": 499, "duration_days": 30,
         "features": ["Tutto il catalogo Film e Serie TV", "Prime Visioni e Cinema d'Autore",
                      "Fino a 720p", "1 dispositivo", "__monthly_price_cents=499"]},
        {"id": "pro-mensile", "name": "Pro · Mensile", "price_cents": 799, "duration_days": 30,
         "features": ["Prime Visioni e Cinema d'Autore", "Fino a 1080p", "2 dispositivi"]},
        {"id": "unlimited-annuale", "name": "Unlimited · Annuale", "price_cents": 9599, "duration_days": 365,
         "features": ["Fino a 1080p", "Dispositivi illimitati"]},
        {"id": "admin1", "name": "Pro · 3 mesi", "price_cents": 2499, "duration_days": 90,
         "features": ["Prime Visioni e Cinema d'Autore", "Fino a 720p"]},
    ]
    plans = FakePlans(seeded)
    assert premium.refresh_seeded_plan_features(plans, "2026-12-13T12:00:00+00:00") == 3
    by_id = {d["id"]: d for d in plans.docs}
    # Valori approvati riallineati, righe mancanti aggiunte, meta intatta.
    assert "Fino a 720p" in by_id["base-mensile"]["features"]
    assert "Senza download" in by_id["base-mensile"]["features"]
    assert "__monthly_price_cents=499" in by_id["base-mensile"]["features"]
    assert "Fino a 1080p" in by_id["pro-mensile"]["features"]
    assert "Download fino a 1080p" in by_id["pro-mensile"]["features"]
    assert "Fino a 4K" in by_id["unlimited-annuale"]["features"]
    assert "Download fino a 2K · 4K UHD MKV con Unlimited Cinema" in by_id["unlimited-annuale"]["features"]
    assert "Novità subito, prime 24 ore solo per te" in by_id["unlimited-annuale"]["features"]
    assert "Novità dopo 24 ore" in by_id["base-mensile"]["features"]
    assert not any("Prime Visioni" in f for d in plans.docs[:3] for f in d["features"])
    assert any("piattaforme" in f for f in by_id["base-mensile"]["features"])
    # Prezzi intatti e piano admin mai toccato; secondo giro idempotente.
    assert by_id["base-mensile"]["price_cents"] == 499
    assert by_id["admin1"]["features"] == ["Prime Visioni e Cinema d'Autore", "Fino a 720p"]
    assert premium.refresh_seeded_plan_features(plans, "2026-12-13T12:00:00+00:00") == 0


def test_christmas_promo_migrates_only_known_monthly_defaults():
    existing = [
        # Mensili ai prezzi default noti (seed/configuratore): scontati.
        {"id": "base-mensile", "name": "Base · Mensile", "price_cents": 499,
         "duration_days": 30, "active": True,
         "features": ["Fino a 720p", "__monthly_price_cents=499"]},
        {"id": "admin-pro", "name": "Pro · Mensile", "price_cents": 799,
         "duration_days": 30, "active": True, "features": []},
        {"id": "unlimited-mensile", "name": "Unlimited · Mensile",
         "price_cents": 1199, "duration_days": 30, "active": True,
         "features": ["__monthly_price_cents=1199"]},
        # Prezzo scelto dall'admin: mai sovrascritto.
        {"id": "custom", "name": "Base · Mensile", "price_cents": 599,
         "duration_days": 30, "active": True, "features": []},
        # Durate lunghe invariate anche al prezzo "da mensile".
        {"id": "base-6-mesi", "name": "Base · 6 mesi", "price_cents": 2394,
         "duration_days": 180, "active": True, "features": []},
        {"id": "pro-3-mesi", "name": "Pro · 3 mesi", "price_cents": 799,
         "duration_days": 90, "active": True, "features": []},
    ]
    plans = FakePlans(existing)
    assert premium.apply_christmas_monthly_promo(plans, "2026-12-16T00:00:00+00:00") == 3
    by_id = {d["id"]: d for d in plans.docs}
    # price_cents scontato = importo addebitato al checkout Stripe/PayPal.
    assert by_id["base-mensile"]["price_cents"] == 399
    assert by_id["base-mensile"]["compare_at_price_cents"] == 499
    assert by_id["base-mensile"]["promo_label"] == "Sconto Natale"
    assert "__monthly_price_cents=399" in by_id["base-mensile"]["features"]
    assert by_id["admin-pro"]["price_cents"] == 649
    assert by_id["admin-pro"]["compare_at_price_cents"] == 799
    assert by_id["unlimited-mensile"]["price_cents"] == 999
    assert by_id["unlimited-mensile"]["compare_at_price_cents"] == 1199
    assert by_id["custom"]["price_cents"] == 599
    assert "compare_at_price_cents" not in by_id["custom"]
    assert by_id["base-6-mesi"]["price_cents"] == 2394
    assert by_id["pro-3-mesi"]["price_cents"] == 799
    # Idempotente: secondo giro non tocca nulla.
    assert premium.apply_christmas_monthly_promo(plans, "2026-12-16T01:00:00+00:00") == 0
    assert {d["id"]: d for d in plans.docs}["base-mensile"]["price_cents"] == 399


def _video(status, progress, resolutions="720p,1080p"):
    return bunny_stream.LibraryVideo(
        videoLibraryId=1, guid=uuid4(), title="Film", status=status,
        encodeProgress=progress, availableResolutions=resolutions,
    )


def test_bunny_video_ready_uses_list_api_enum():
    assert bunny_stream.video_ready(_video(4, 100)) is True   # encoding finito
    assert bunny_stream.video_ready(_video(4, None)) is True
    assert bunny_stream.video_ready(_video(4, 45)) is False   # parziale
    assert bunny_stream.video_ready(_video(3, 45)) is False   # transcoding in corso
    assert bunny_stream.video_ready(_video(3, 100)) is True   # legacy completo
    assert bunny_stream.video_ready(_video(None, 100)) is True
    assert bunny_stream.video_ready(_video(None, 45)) is False
    assert bunny_stream.video_ready(_video(5, 100)) is False  # errore


def test_bunny_refresh_pending_title_only_for_pending():
    updates = []

    class Col:
        def update_one(self, query, update):
            updates.append((query, update))

    row = {"_id": "x", "bunny_state": "pending", "title": "Vecchio nome.mp4"}
    out = bunny_stream.refresh_pending_title(Col(), row, "[tmdb:movie:123] Film")
    assert out["title"] == "[tmdb:movie:123] Film"
    assert updates and updates[0][1]["$set"]["title"] == "[tmdb:movie:123] Film"
    linked = {"_id": "y", "bunny_state": "linked", "title": "Film"}
    assert bunny_stream.refresh_pending_title(Col(), linked, "Altro") is linked
    assert len(updates) == 1


def test_seed_unlimited_cinema_only_annual_5999_and_legacy_disabled():
    legacy = [
        {"id": f"unlimited-cinema-{k}", "kind": "addon_unlimited_cinema",
         "name": f"Unlimited Cinema · {label}", "price_cents": price,
         "duration_days": days, "interval": interval, "active": True}
        for k, label, price, days, interval in (
            ("mensile", "Mensile", 299, 30, "month"),
            ("3-mesi", "3 mesi", 799, 90, "custom"),
            ("6-mesi", "6 mesi", 1499, 180, "custom"),
            ("annuale", "Annuale", 2499, 365, "year"),
        )
    ]
    plans = FakePlans(legacy)
    premium.seed_premium_plans(plans, "2026-12-17T00:00:00+00:00")
    by_id = {d["id"]: d for d in plans.docs}
    annual = by_id["unlimited-cinema-annuale"]
    assert annual["kind"] == "addon_unlimited_cinema"
    assert annual["price_cents"] == 5999
    assert annual["duration_days"] == 365 and annual["interval"] == "year"
    assert annual["active"] is True
    assert all(by_id[f"unlimited-cinema-{k}"]["active"] is False
               for k in ("mensile", "3-mesi", "6-mesi"))
    assert premium.is_annual_cinema_addon_plan(annual)
    assert not premium.is_annual_cinema_addon_plan(by_id["unlimited-cinema-mensile"])
    # Idempotente: secondo seed non ricrea durate brevi né cambia prezzo.
    premium.seed_premium_plans(plans, "2026-12-17T01:00:00+00:00")
    by_id = {d["id"]: d for d in plans.docs}
    assert by_id["unlimited-cinema-annuale"]["price_cents"] == 5999
