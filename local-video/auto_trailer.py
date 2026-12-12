#!/usr/bin/env python3
"""Crea un trailer MP4 da un HLS VOD autorizzato o da un file locale."""

import argparse
import json
import math
import os
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.parse import urlsplit


SCENE_SCORE = re.compile(r"pts_time:([\d.]+)\s*\n\s*lavfi\.scene_score=([\d.]+)")
NETWORK_TIMEOUT = "15000000"


def run(arguments, timeout=120):
    result = subprocess.run(arguments, capture_output=True, text=True, timeout=timeout)
    if result.returncode:
        # Gli URL firmati e le intestazioni non devono finire nei log.
        raise RuntimeError(f"{arguments[0]} non è riuscito a leggere o elaborare la sorgente.")
    return result.stdout


def input_options(source, referer):
    url = urlsplit(source)
    if url.scheme == "https" and url.hostname and not url.username:
        options = ["-protocol_whitelist", "https,tls,tcp,crypto", "-rw_timeout", NETWORK_TIMEOUT]
        if referer:
            if not referer.startswith("https://") or any(c in referer for c in "\r\n"):
                raise ValueError("Il Referer deve essere un URL HTTPS.")
            options.extend(["-referer", referer])
        return options
    # Usare un percorso assoluto impedisce che un nome inizi con opzioni CLI.
    if Path(source).is_file():
        return ["-protocol_whitelist", "file,crypto,data"]
    raise ValueError("Indichi un file locale esistente oppure un URL HTTPS.")


def choose_windows(duration, trailer_seconds):
    start = min(45, duration * 0.08)
    end = duration * 0.62
    available = end - start
    if available < trailer_seconds + 20:
        raise ValueError(f"Sorgente troppo breve per un trailer di {trailer_seconds} secondi con scene distinte prima del finale.")

    # Riduce la durata delle inquadrature verso la chiusura del montaggio.
    clip_lengths = [9, 8, 8, 7, 7, 6, 5, 4, 3, 3]
    if trailer_seconds >= 90:
        clip_lengths[3:3] = [8, 7, 6, 5, 4]
    if trailer_seconds == 120:
        clip_lengths[4:4] = [8, 7, 6, 5, 4]
    spacing = (available - trailer_seconds) / len(clip_lengths)
    window_start = start
    for clip_length in clip_lengths:
        sample_length = min(8.0, spacing)
        yield window_start + (spacing - sample_length) / 2, sample_length, clip_length
        window_start += spacing + clip_length


def choose_scene(source, options, video_index, start, sample_length):
    if sample_length < 0.5:
        return start
    scores = run([
        "ffmpeg", "-nostdin", "-v", "error", "-filter_threads", "1", "-threads", "2", *options,
        "-ss", f"{start:.3f}", "-t", f"{sample_length:.3f}", "-i", source,
        "-map", f"0:{video_index}", "-an",
        "-vf", r"scale=320:-2,select=gt(scene\,0.24),metadata=print:key=lavfi.scene_score:file=-",
        "-f", "null", "-",
    ])
    hits = [(float(score), float(position)) for position, score in SCENE_SCORE.findall(scores)]
    return start + (min(sample_length, max(hits)[1]) if hits else sample_length / 2)


def generate(source, output, referer=None, trailer_seconds=90):
    options = input_options(source, referer)
    if options[1] == "file,crypto,data":
        source = str(Path(source).resolve())
    source_args = [*options, "-i", source]
    probe = json.loads(run([
        "ffprobe", "-v", "error", *source_args, "-show_entries",
        "format=duration:stream=index,codec_type,width,height,color_transfer:stream_tags=language",
        "-of", "json",
    ]))
    try:
        duration = float(probe.get("format", {}).get("duration", 0))
    except (ValueError, TypeError):
        duration = 0
    if not math.isfinite(duration) or duration < 6:
        raise ValueError("Serve un video VOD con durata nota e di almeno 6 secondi.")
    streams = probe.get("streams", [])
    videos = [stream for stream in streams if stream["codec_type"] == "video" and stream.get("height", 0) > 0]
    if not videos:
        raise ValueError("Nessuna traccia video trovata.")
    preview_sizes = [stream for stream in videos if stream["height"] <= 720 and stream.get("width", 0) <= 1280]
    video = max(preview_sizes, key=lambda stream: stream["height"]) if preview_sizes else min(videos, key=lambda stream: stream["height"])
    audio = [stream for stream in streams if stream["codec_type"] == "audio"]
    italian = next((stream for stream in audio if stream.get("tags", {}).get("language", "").lower() in {"it", "ita", "it-it"}), None)
    selected_audio = italian or (audio[0] if audio else None)
    video_filter = "scale=w='min(1280,iw)':h='min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1"
    if video.get("color_transfer") in {"smpte2084", "arib-std-b67"}:
        video_filter = "zscale=transfer=linear:npl=100,format=gbrpf32le,tonemap=mobius,zscale=transfer=bt709:primaries=bt709:matrix=bt709," + video_filter
    output = Path(output).resolve()
    if output.suffix.lower() != ".mp4":
        raise ValueError("Il file di destinazione deve terminare in .mp4.")
    windows = list(choose_windows(duration, trailer_seconds))
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".trailer-", dir=output.parent) as temp:
        work = Path(temp)
        clips = []
        for index, (start, sample_length, clip_length) in enumerate(windows):
            position = choose_scene(source, options, video["index"], start, sample_length)
            mapping = ["-map", f"0:{selected_audio['index']}", "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2"] if selected_audio else ["-an"]
            filters = video_filter + ",fps=24"
            if index == 0:
                filters += ",fade=t=in:d=0.25"
            if index == len(windows) - 1:
                filters += f",fade=t=out:st={clip_length - 0.5}:d=0.5"
            if selected_audio:
                mapping.extend(["-af", f"afade=t=in:d=0.12,afade=t=out:st={clip_length - 0.18}:d=0.18"])
            clip = work / f"{index:02}.mp4"
            run([
                "ffmpeg", "-nostdin", "-v", "error", "-filter_threads", "1", "-threads", "2",
                "-ss", f"{position:.3f}", *source_args,
                "-t", str(clip_length), "-map", f"0:{video['index']}", *mapping, "-vf", filters,
                "-c:v", "libx264", "-threads", "2", "-preset", "fast", "-crf", "23",
                "-pix_fmt", "yuv420p", str(clip),
            ])
            clips.append((clip, clip_length))
        listing = work / "clips.txt"
        listing.write_text("".join(f"file '{clip.name}'\nduration {length}\n" for clip, length in clips), encoding="utf-8")
        trailer = work / "trailer.mp4"
        run([
            "ffmpeg", "-nostdin", "-v", "error", "-f", "concat", "-safe", "1",
            "-i", str(listing), "-c", "copy", "-movflags", "+faststart", str(trailer),
        ])
        actual = float(run([
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "csv=p=0", str(trailer),
        ]).strip())
        if not math.isfinite(actual) or abs(actual - trailer_seconds) > 0.5:
            raise RuntimeError("La durata del montaggio è incompleta.")
        os.replace(trailer, output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", help="Playlist HLS VOD HTTPS o file locale")
    parser.add_argument("output", help="MP4 di destinazione")
    parser.add_argument("--referer")
    parser.add_argument("--duration", type=int, choices=(60, 90, 120), default=90, help="Durata del montaggio in secondi")
    args = parser.parse_args()
    try:
        generate(args.source, args.output, args.referer, args.duration)
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        parser.exit(1, f"Generazione interrotta: {error if not isinstance(error, subprocess.TimeoutExpired) else 'tempo massimo superato'}\n")
    print(f"Trailer pronto: {args.output}")


if __name__ == "__main__":
    main()
