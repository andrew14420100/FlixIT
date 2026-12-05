"""Studio MKV format regression tests (no external services or real media)."""
import asyncio
import importlib.util
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from fastapi import HTTPException
import studio_dashboard as studio


def test_identify_mkv_preserves_extension():
    async def tmdb(path, *args):
        return {"id": 123, "title": "Synthetic", "episode_number": 2}
    core = SimpleNamespace(fetch_tmdb_data=tmdb)
    movie = asyncio.run(studio.identify(core, "Synthetic [tmdb-123].MKV"))
    assert movie[:2] == ("movie/123", "Film [tmdb-123].mkv")
    episode = asyncio.run(studio.identify(core, "Synthetic S01E02 [tmdb-123].mkv"))
    assert episode[:2] == ("tv/123/1/2", "Serie S01E02 [tmdb-123].mkv")
    with pytest.raises(HTTPException):
        asyncio.run(studio.identify(core, "Synthetic [tmdb-123].avi"))


def test_mkv_remux_preserves_video(tmp_path, monkeypatch):
    folder = Path(__file__).resolve().parents[2] / "local-video"
    monkeypatch.syspath_prepend(str(folder))
    spec = importlib.util.spec_from_file_location("studio_importer_test", folder / "importer.py")
    importer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(importer)
    info = {"codec": "hevc", "audio": [{"codec": "aac"}, {"codec": "dts"}]}
    with patch.object(importer, "analyze", return_value=info), patch.object(importer.subprocess, "run") as run:
        importer.remux_mkv(tmp_path / "input.mkv", tmp_path / "output.part")
        cmd = run.call_args.args[0]
        assert cmd[cmd.index("-c:v") + 1] == "copy"
        assert cmd[cmd.index("-tag:v") + 1] == "hvc1"
        assert cmd[cmd.index("-c:a") + 1] == "aac"
        assert cmd[cmd.index("-c:a:0") + 1] == "copy"
        assert cmd[-3:-1] == ["-f", "mp4"]
    with patch.object(importer, "analyze", return_value={"codec": "unknown"}), patch.object(importer.subprocess, "run") as run:
        with pytest.raises(ValueError):
            importer.remux_mkv(tmp_path / "input.mkv", tmp_path / "output.part")
        run.assert_not_called()
