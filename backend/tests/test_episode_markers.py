import pytest
from pydantic import ValidationError

from services.episode_markers import EpisodeMarkers, public_markers


def test_markers_validi():
    data = EpisodeMarkers(recap={"start": 0, "end": 45}, intro={"start": 45, "end": 105})
    assert data.intro.end == 105
    assert public_markers({"intro": {"start": 10, "end": 70}}) == {
        "intro": {"start": 10.0, "end": 70.0}, "recap": None}
    assert public_markers(None) == {"intro": None, "recap": None}


def test_markers_invalidi():
    with pytest.raises(ValidationError):
        EpisodeMarkers(intro={"start": 90, "end": 30})
    with pytest.raises(ValidationError):
        EpisodeMarkers(recap={"start": 0, "end": 5000})
    # Dati vecchi/cor rotti non devono rompere il player.
    assert public_markers({"intro": {"start": "x"}})["intro"] is None
