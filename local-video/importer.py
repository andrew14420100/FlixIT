from media_probe import analyze, scan_metadata
import re
import time
import shutil
import subprocess
from pathlib import Path
from tmdb_match import identify

BASE = Path(__file__).resolve().parent
INBOX = BASE / "inbox"
MEDIA = BASE / "media"

previous = {}

def remux_mkv(file, temp):
    """Keep the original video stream; convert audio for MP4 playback."""
    info = analyze(file)
    if info.get("codec") not in {"h264", "hevc", "av1", "vp9"}:
        raise ValueError("Codec video non compatibile con il profilo MP4")
    command = [
        "ffmpeg", "-nostdin", "-v", "error", "-n", "-i", str(file),
        "-map", "0:V:0", "-map", "0:a?", "-c:v", "copy",
        "-c:a", "aac", "-b:a", "256k",
    ]
    if info.get("codec") == "hevc":
        command += ["-tag:v", "hvc1"]
    for index, audio in enumerate(info.get("audio", [])):
        if audio.get("codec") == "aac":
            command += [f"-c:a:{index}", "copy"]
    command += ["-movflags", "+faststart", "-f", "mp4", str(temp)]
    subprocess.run(command, check=True, timeout=3600)


def scan():
    current = {}

    for file in INBOX.iterdir():
        if not file.is_file() or file.is_symlink() or file.suffix.lower() not in {".mp4", ".mkv"}:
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
            temp.unlink(missing_ok=True)
            if file.suffix.lower() == ".mkv":
                remux_mkv(file, temp)
            else:
                shutil.copy2(file, temp)
            temp.rename(target)
            print(f"Importato: {target}", flush=True)
        except (OSError, ValueError, StopIteration, subprocess.SubprocessError) as exc:
            temp.unlink(missing_ok=True)
            print(f"Errore: {exc}", flush=True)

    previous.clear()
    previous.update(current)

if __name__ == "__main__":
    INBOX.mkdir(parents=True, exist_ok=True)
    MEDIA.mkdir(parents=True, exist_ok=True)
    print("Importazione automatica attiva", flush=True)
    while True:
        scan()
        scan_metadata(MEDIA)
        time.sleep(30)
