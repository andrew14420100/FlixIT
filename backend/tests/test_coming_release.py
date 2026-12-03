"""«In arrivo!»: orario di pubblicazione di ogni piattaforma in ora italiana (test puri, senza database)."""
from datetime import datetime, timezone

from services.coming_streaming import is_released, release_moment, with_time


def hhmm(coming):
    moment = release_moment(coming)
    return moment.strftime("%Y-%m-%d %H:%M") if moment else None


def test_orari_in_inverno():
    # Dicembre: Italia UTC+1, Pacifico UTC-8.
    assert hhmm({"date": "2026-12-12", "platform": "Netflix"}) == "2026-12-12 09:00"
    assert hhmm({"date": "2026-12-12", "platform": "Disney+"}) == "2026-12-12 09:00"
    assert hhmm({"date": "2026-12-12", "platform": "HBO Max"}) == "2026-12-12 09:00"
    assert hhmm({"date": "2026-12-12", "platform": "Prime Video"}) == "2026-12-12 01:00"
    # Apple TV pubblica alle 18:00 del Pacifico della sera prima: le 3:00 in Italia.
    assert hhmm({"date": "2026-12-12", "platform": "Apple TV"}) == "2026-12-12 03:00"


def test_orari_con_ora_legale():
    # Luglio: Italia UTC+2, Pacifico UTC-7. La differenza resta 9 ore.
    assert hhmm({"date": "2026-07-10", "platform": "Netflix"}) == "2026-07-10 09:00"
    assert hhmm({"date": "2026-07-10", "platform": "Prime Video"}) == "2026-07-10 02:00"


def test_piattaforma_o_data_sconosciute():
    assert release_moment({"date": "2026-12-12", "platform": "Piattaforma qualsiasi"}) is None
    assert release_moment({"date": "non-una-data", "platform": "Netflix"}) is None
    assert release_moment(None) is None


def test_with_time_aggiunge_orario_ed_e_idempotente():
    once = with_time({"date": "2026-12-12", "platform": "Netflix", "title": "X"})
    assert once["time"] == "09:00" and once["date"] == "2026-12-12" and once["title"] == "X"
    assert once["at"].startswith("2026-12-12T09:00:00")
    assert with_time(once) == once  # ricalcolarlo non sposta la data


def test_uscito_solo_dopo_l_orario_esatto():
    c = {"date": "2026-12-12", "platform": "Netflix"}  # 9:00 italiane = 8:00 UTC
    assert is_released(c, now=datetime(2026, 12, 12, 7, 59, tzinfo=timezone.utc)) is False
    assert is_released(c, now=datetime(2026, 12, 12, 8, 0, tzinfo=timezone.utc)) is True


def test_senza_orario_noto_conta_il_giorno_italiano():
    c = {"date": "2026-12-12", "platform": "RaiPlay"}
    assert is_released(c, now=datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)) is False
    assert is_released(c, now=datetime(2026, 12, 12, 23, 30, tzinfo=timezone.utc)) is True  # già il 13 in Italia
    assert is_released({"platform": "Netflix"}) is True  # senza data non resta bloccato in «In arrivo!»
