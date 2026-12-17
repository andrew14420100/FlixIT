"""Enforcement Premium: limite dispositivi, pubblicità per piano, esenzione admin.

Unit test con collezioni finte, senza MongoDB.
"""
from datetime import datetime, timedelta, timezone

import pytest

from services import devices
from services.ads import HOUSE_ADS

NOW = datetime(2026, 12, 14, 15, 0, tzinfo=timezone.utc)


class FakeCollection:
    def __init__(self, docs=()):
        self.docs = [dict(d) for d in docs]

    def create_index(self, *args, **kwargs):
        return "idx"

    def find(self, query=None, projection=None):
        return [dict(d) for d in self.docs if self._match(d, query or {})]

    def find_one(self, query, projection=None):
        for doc in self.docs:
            if self._match(doc, query):
                return dict(doc)
        return None

    def insert_one(self, doc):
        self.docs.append(dict(doc))
        return type("R", (), {"inserted_id": doc.get("id")})()

    def update_one(self, query, update, upsert=False):
        for doc in self.docs:
            if self._match(doc, query):
                doc.update(update.get("$set") or {})
                return type("R", (), {"matched_count": 1})()
        return type("R", (), {"matched_count": 0})()

    def delete_one(self, query):
        before = len(self.docs)
        self.docs = [d for d in self.docs if not self._match(d, query)]
        return type("R", (), {"deleted_count": before - len(self.docs)})()

    @staticmethod
    def _match(doc, query):
        return all(doc.get(k) == v for k, v in query.items())


class FakeDb(dict):
    def __getitem__(self, name):
        return self.setdefault(name, FakeCollection())


def user(plan_name=None, role="user", active=True):
    premium = {"active": False, "expiresAt": None, "plan_id": None, "plan_name": None}
    if plan_name:
        premium = {"active": active, "expiresAt": (NOW + timedelta(days=30)).isoformat(),
                   "plan_id": plan_name.lower().split(" ")[0] + "-mensile", "plan_name": plan_name}
    return {"id": "u1", "email": "a@example.com", "role": role, "premium": premium}


def test_base_second_device_blocked():
    db = FakeDb()
    base = user("Base · Mensile")
    assert devices.register_device(db, base, "device-phone-1", now=NOW)
    # Stesso dispositivo: entra sempre.
    assert devices.register_device(db, base, "device-phone-1", now=NOW)
    with pytest.raises(devices.DeviceLimitReached) as exc:
        devices.register_device(db, base, "device-tv-2", now=NOW)
    detail = exc.value.detail()
    assert detail["code"] == "device_limit"
    assert detail["limit"] == 1
    assert "piano Base (1 dispositivo)" in detail["message"]


def test_pro_two_devices_third_blocked():
    db = FakeDb()
    pro = user("Pro · Mensile")
    devices.register_device(db, pro, "device-one-1", now=NOW)
    devices.register_device(db, pro, "device-two-2", now=NOW)
    with pytest.raises(devices.DeviceLimitReached):
        devices.register_device(db, pro, "device-three-3", now=NOW)


def test_unlimited_and_free_unlimited_devices():
    db = FakeDb()
    for account in (user("Unlimited · Mensile"), user()):
        for i in range(5):
            assert devices.register_device(db, account, f"device-{account['id']}-{i}-x", now=NOW)


def test_admin_and_coadmin_exempt():
    db = FakeDb()
    for role in ("admin", "superadmin"):
        account = user("Base · Mensile", role=role)
        # Nessuna registrazione, nessun blocco, nessuna pubblicità.
        assert devices.register_device(db, account, "device-any-1", now=NOW) is None
        assert devices.device_limit(account) is None
        assert devices.ad_count(account) == 0
        assert devices.list_devices(db, account)["exempt"] is True


def test_removal_and_logout_free_slot():
    db = FakeDb()
    base = user("Base · Mensile")
    devices.register_device(db, base, "device-old-phone", now=NOW)
    listed = devices.list_devices(db, base, "device-old-phone", now=NOW)
    assert listed["limit"] == 1 and listed["devices"][0]["current"] is True
    # Rimozione dalla pagina Account: slot libero e sessione invalidata.
    row_id = listed["devices"][0]["id"]
    device_hash = devices.hash_device_id("device-old-phone")
    assert devices.device_still_registered(db, base, device_hash)
    assert devices.remove_device(db, base, row_id)
    assert not devices.device_still_registered(db, base, device_hash)
    devices.register_device(db, base, "device-new-phone", now=NOW)
    # Logout libera lo slot.
    assert devices.release_device(db, base, "device-new-phone")
    devices.register_device(db, base, "device-third-3", now=NOW)


def test_stale_device_expires_after_30_days():
    db = FakeDb()
    base = user("Base · Mensile")
    devices.register_device(db, base, "device-old-1", now=NOW - timedelta(days=31))
    # Il vecchio dispositivo è scaduto: il nuovo entra.
    devices.register_device(db, base, "device-new-2", now=NOW)
    assert len(devices.list_devices(db, base, now=NOW)["devices"]) == 1


def test_ad_counts_per_plan():
    assert devices.ad_count(user("Base · Mensile")) == 1
    assert devices.ad_count(user("Pro · Mensile")) == 0
    assert devices.ad_count(user("Unlimited · Annuale")) == 0
    assert devices.ad_count(user()) == 2  # free: policy storica invariata
    assert devices.ad_count(user("Base · Mensile", active=False)) == 2  # scaduto = free


def test_quality_caps_per_plan():
    # Approvati 15/12/2026: Base 720p, Pro 1080p, Unlimited 4K, free 720p.
    assert devices.quality_cap(user()) == 720
    assert devices.quality_cap(None) == 720
    assert devices.quality_cap(user("Base · Mensile")) == 720
    assert devices.quality_cap(user("Pro · Mensile")) == 1080
    assert devices.quality_cap(user("Unlimited · Annuale")) == 2160
    assert devices.quality_cap(user("Pro · Mensile", active=False)) == 720
    for role in ("admin", "superadmin"):
        assert devices.quality_cap(user("Base · Mensile", role=role)) is None
    quality = devices.playback_quality(user("Pro · Mensile"))
    assert quality["tier"] == "pro" and quality["max_height"] == 1080
    assert quality["max_label"] == "1080p" and quality["exempt"] is False
    assert devices.playback_quality(user("Unlimited · Mensile"))["max_label"] == "4K UHD"
    assert devices.playback_quality(user(role="admin"))["max_label"] == "4K UHD"


def test_download_and_early_access_per_plan():
    # Download: free/Base no, Pro 1080p, Unlimited 2K, Cinema 4K MKV, admin sì.
    assert devices.download_allowed(user()) is False
    assert devices.download_allowed(user("Base · Mensile")) is False
    assert devices.download_cap(user("Pro · Mensile")) == 1080
    assert devices.download_cap(user("Unlimited · Mensile")) == 1440
    cinema = user("Unlimited · Mensile")
    cinema["unlimited_cinema"] = {"active": True, "expiresAt": "2027-01-13T15:00:00+00:00"}
    assert devices.download_cap(cinema) == 2160
    assert devices.plan_entitlements(cinema)["download"]["max_label"] == "4K UHD MKV"
    assert devices.download_allowed(user("Pro · Mensile", active=False)) is False
    # Accesso anticipato 24h: solo Unlimited e admin/superadmin.
    assert devices.early_access_allowed(user()) is False
    assert devices.early_access_allowed(user("Base · Mensile")) is False
    assert devices.early_access_allowed(user("Pro · Mensile")) is False
    assert devices.early_access_allowed(user("Unlimited · Mensile")) is True
    for role in ("admin", "superadmin"):
        account = user(role=role)
        assert devices.download_allowed(account) is True
        assert devices.download_cap(account) is None  # esente, nessun tetto
        assert devices.early_access_allowed(account) is True
        ent = devices.plan_entitlements(account)
        assert ent["exempt"] is True and ent["ads"] == 0 and ent["devices"] is None
        assert ent["download"] == {"allowed": True, "max_height": None, "max_label": "4K UHD MKV"}
        assert ent["early_access"] is True
    ent = devices.plan_entitlements(user("Base · Mensile"))
    assert ent["quality"]["max_height"] == 720 and ent["devices"] == 1 and ent["ads"] == 1
    assert ent["download"]["allowed"] is False and ent["early_access"] is False


MASTER = """#EXTM3U
#EXT-X-VERSION:6
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Italiano",URI="audio/it.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=1280x720,AUDIO="audio"
720p/video.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1920x1080,AUDIO="audio"
1080p/video.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=16000000,RESOLUTION=3840x2160,AUDIO="audio"
2160p/video.m3u8
"""


def test_filter_master_playlist_caps_variants():
    base = "https://demo.b-cdn.net/guid/playlist.m3u8"
    filtered = devices.filter_master_playlist(MASTER, base, 1080)  # tetto Pro
    assert "2160p" not in filtered
    assert "https://demo.b-cdn.net/guid/1080p/video.m3u8" in filtered
    assert "https://demo.b-cdn.net/guid/720p/video.m3u8" in filtered
    assert 'URI="https://demo.b-cdn.net/guid/audio/it.m3u8"' in filtered
    free = devices.filter_master_playlist(MASTER, base, 720)
    assert "1080p" not in free and "720p/video.m3u8" in free
    # Nessun tetto (admin): tutto resta, URI assoluti.
    assert "2160p/video.m3u8" in devices.filter_master_playlist(MASTER, base, None)


def test_filter_master_playlist_fallback_lowest_rendition():
    # Bunny non ha ancora creato le rendition basse: resta la più bassa,
    # la visione non si blocca.
    only_4k = MASTER.split("#EXT-X-STREAM-INF:BANDWIDTH=16000000")[0].split("#EXT-X-STREAM-INF")[0] + \
        "#EXT-X-STREAM-INF:BANDWIDTH=16000000,RESOLUTION=3840x2160\n2160p/video.m3u8\n"
    filtered = devices.filter_master_playlist(
        only_4k, "https://demo.b-cdn.net/guid/playlist.m3u8", 720)
    assert "2160p/video.m3u8" in filtered


CROPPED_MASTER = """#EXTM3U
#EXT-X-VERSION:6
#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1280x534
720p/video.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=8000000,RESOLUTION=1920x800
1080p/video.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=12000000,RESOLUTION=2560x1066
1440p/video.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=28000000,RESOLUTION=3840x1600
2160p/video.m3u8
"""


def test_filter_master_playlist_uses_quality_class_not_raw_height():
    base = "https://demo.b-cdn.net/guid/playlist.m3u8"
    # 2560x1066 è classe 1440p: non deve passare sotto il tetto Pro 1080p
    # solo perché l'altezza grezza è 1066.
    pro = devices.filter_master_playlist(CROPPED_MASTER, base, 1080)
    assert "1440p/video.m3u8" not in pro and "2160p/video.m3u8" not in pro
    assert "1080p/video.m3u8" in pro and "720p/video.m3u8" in pro
    base_plan = devices.filter_master_playlist(CROPPED_MASTER, base, 720)
    assert "1080p/video.m3u8" not in base_plan
    assert "720p/video.m3u8" in base_plan


def test_filter_master_playlist_force_top_for_native_hls():
    base = "https://demo.b-cdn.net/guid/playlist.m3u8"
    # Safari parte dal massimo consentito: Pro solo 1080p, admin solo la
    # migliore rendition reale (qui 3840x1600, classe 4K).
    pro = devices.filter_master_playlist(CROPPED_MASTER, base, 1080, force_top=True)
    assert "1080p/video.m3u8" in pro
    assert "720p/video.m3u8" not in pro and "1440p/video.m3u8" not in pro
    admin = devices.filter_master_playlist(CROPPED_MASTER, base, None, force_top=True)
    assert "2160p/video.m3u8" in admin and "1440p/video.m3u8" not in admin


def test_house_ads_ready_when_no_campaigns():
    assert len(HOUSE_ADS) >= 2
    assert all(ad["kind"] == "house" and ad["click_url"] == "/premium" for ad in HOUSE_ADS)


def test_no_device_id_keeps_current_behaviour():
    db = FakeDb()
    assert devices.register_device(db, user("Base · Mensile"), None, now=NOW) is None
    assert devices.register_device(db, user("Base · Mensile"), "", now=NOW) is None
