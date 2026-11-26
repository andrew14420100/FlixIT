from media_probe import scan_metadata
import re
import time
import shutil
from pathlib import Path
from tmdb_match import identify

BASE = Path(__file__).resolve().parent
INBOX = BASE / "inbox"
MEDIA = BASE / "media"

previous = {}

def scan():
    current = {}

    for file in INBOX.glob("*.mp4"):
        if not file.is_file() or file.is_symlink():
            continue

        stat = file.stat()
        state = (stat.st_size, stat.st_mtime_ns)
        current[file] = state

        if previous.get(file) != state:
            continue

        tmdb = re.search(
            r"\[tmdb-([1-9]\d{0,11})\]",
            file.name, re.I
        )

        if tmdb:
            tmdb_id = tmdb.group(1)
        else:
            tmdb_id = identify(file.name)
            if not tmdb_id:
                continue

        episode = re.search(
            r"S(\d+)E(\d+)", file.name, re.I
        )

        if episode:
            season, ep = map(int, episode.groups())
            if season < 1 or ep < 1:
                continue
            target = MEDIA / "tv" / tmdb_id / str(season) / f"{ep}.mp4"
        else:
            target = MEDIA / "movie" / f"{tmdb_id}.mp4"

        if target.exists():
            continue

        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_suffix(".part")

        try:
            shutil.copy2(file, temp)
            temp.rename(target)
            print(f"Importato: {target}", flush=True)
        except OSError as exc:
            print(f"Errore: {exc}", flush=True)

    previous.clear()
    previous.update(current)

print("Importazione automatica attiva", flush=True)

while True:
    scan()
    scan_metadata(MEDIA)
    time.sleep(30)
