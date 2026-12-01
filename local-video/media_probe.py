import json
import subprocess
from pathlib import Path

def analyze(file):
    result = subprocess.run(
        [
            "ffprobe", "-v", "error",
            "-show_streams", "-show_format",
            "-of", "json", str(file)
        ],
        capture_output=True,
        text=True,
        timeout=30,
        check=True
    )

    data = json.loads(result.stdout)
    video = next(
        s for s in data["streams"]
        if s.get("codec_type") == "video"
        and not s.get("disposition", {}).get("attached_pic")
    )

    audio = [
        {
            "index": s["index"],
            "language": s.get("tags", {}).get("language", "und"),
            "codec": s.get("codec_name"),
            "channels": s.get("channels")
        }
        for s in data["streams"]
        if s.get("codec_type") == "audio"
    ]

    width = video.get("width", 0)
    height = video.get("height", 0)
    transfer = video.get("color_transfer")

    return {
        "width": width,
        "height": height,
        "quality": "4K" if width >= 3840 and height >= 1600 else f"{height}p",
        "codec": video.get("codec_name"),
        "hdr": transfer in ("smpte2084", "arib-std-b67"),
        "bitrate": data["format"].get("bit_rate"),
        "duration": data["format"].get("duration"),
        "audio": audio,
        "italian": any(
            a["language"].lower() in ("ita", "it", "it-it")
            for a in audio
        )
    }

def scan_metadata(root):
    for file in Path(root).rglob("*.mp4"):
        output = file.with_suffix(".json")

        try:
            if output.exists() and output.stat().st_mtime >= file.stat().st_mtime:
                continue

            metadata = analyze(file)
            temp = output.with_suffix(".tmp")
            temp.write_text(json.dumps(metadata, indent=2))
            temp.replace(output)

            print(f"Analizzato: {file.name}", flush=True)

        except Exception as error:
            print(f"Errore analisi: {file.name}: {error}", flush=True)
