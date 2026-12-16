"""Provider IT per le file piattaforma della home: nomi canonici, niente varianti spurie.

«Netflix basic with Ads» diventava «Netflix basic» (suffisso « with ads»
tolto prima di « basic with ads»): una piattaforma inesistente separata da
Netflix. I canali («HBO Max Amazon Channel») e i vecchi nomi («Disney Plus»,
«Max») devono confluire nella piattaforma canonica, e l'id TMDB noto vince
sul nome.
"""
from services.user_features import KNOWN_PLATFORMS, platform_name, provider_platform


def test_piani_con_pubblicita_confluiscono_nella_piattaforma():
    assert platform_name("Netflix basic with Ads") == "Netflix"
    assert platform_name("Netflix Standard with Ads") == "Netflix"
    assert platform_name("Netflix basic") == "Netflix"


def test_canali_e_vecchi_nomi():
    assert platform_name("HBO Max Amazon Channel") == "HBO Max"
    assert platform_name("Max") == "HBO Max"
    assert platform_name("Disney Plus") == "Disney+"
    assert platform_name("Amazon Prime Video") == "Prime Video"
    assert platform_name("Apple TV Plus") == "Apple TV"
    assert platform_name("Paramount Plus") == "Paramount+"
    assert platform_name("") == ""


def test_id_tmdb_vince_sul_nome():
    assert provider_platform({"provider_id": 337, "provider_name": "Disney Plus"}) == "Disney+"
    assert provider_platform({"provider_id": 1899, "provider_name": "Max"}) == "HBO Max"
    assert provider_platform({"provider_id": 1796, "provider_name": "Netflix basic with Ads"}) == "Netflix"
    # Id sconosciuto (canale/variante): decide il nome normalizzato.
    assert provider_platform({"provider_id": 99999, "provider_name": "HBO Max Amazon Channel"}) == "HBO Max"


def test_solo_piattaforme_canoniche_note():
    assert {"Netflix", "TIMVISION", "HBO Max", "NOW", "Paramount+", "Sky Go"} <= KNOWN_PLATFORMS
    assert provider_platform({"provider_id": 99998, "provider_name": "Provider Sconosciuto"}) not in KNOWN_PLATFORMS
