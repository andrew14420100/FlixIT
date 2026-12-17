"""Remux server-side della rendition HLS 1440p Bunny in MP4 frammentato.

Il browser non riceve mai master, variante, segmenti o URL Bunny: riceve
solo il percorso same-origin con token monouso gestito da
``premium_download``. Qui la playlist viene scaricata dal server, ogni URI
viene vincolato allo stesso host Bunny e allo stesso GUID video, poi viene
ricostruita una media playlist con sole direttive note. FFmpeg legge quella
playlist locale e fa ``-c copy`` (nessuna ricodifica, nessuna perdita).
"""
from __future__ import annotations

import os
import re
import shutil
import tempfile
from pathlib import Path
from urllib.parse import urljoin, urlparse

from services import devices as rules
from services import entitlements as ent

REMUX_HEIGHT = 1440
MAX_PLAYLIST_BYTES = 4 * 1024 * 1024
MAX_SEGMENTS = 20000
MAX_DURATION_SECONDS = 12 * 3600
_ATTR_RE = re.compile(r'([A-Z0-9-]+)=("[^"]*"|[^,]*)')
_URI_RE = re.compile(r'URI="([^"]+)"')
_SEGMENT_EXTENSIONS = {
    ".ts", ".m4s", ".mp4", ".aac", ".mp3", ".m4a", ".cmfv", ".cmfa", "",
}


class RemuxUnavailable(RuntimeError):
    """La rendition 1440p non è presente o non è utilizzabile in sicurezza."""


def _env_int(name: str, default: int, minimum: int, maximum: int) -> int:
    try:
        value = int(os.environ.get(name, str(default)))
    except (TypeError, ValueError):
        value = default
    return min(max(value, minimum), maximum)


def remux_concurrency() -> int:
    return _env_int("FLIXIT_2K_REMUX_CONCURRENCY", 2, 1, 8)


def remux_queue_timeout_seconds() -> int:
    return _env_int("FLIXIT_2K_REMUX_QUEUE_TIMEOUT_SECONDS", 15, 1, 120)


def remux_first_chunk_timeout_seconds() -> int:
    return _env_int("FLIXIT_2K_REMUX_FIRST_CHUNK_TIMEOUT_SECONDS", 60, 5, 300)


def remux_idle_timeout_seconds() -> int:
    return _env_int("FLIXIT_2K_REMUX_IDLE_TIMEOUT_SECONDS", 180, 15, 900)


def remux_total_timeout_seconds() -> int:
    return _env_int("FLIXIT_2K_REMUX_TOTAL_TIMEOUT_SECONDS", 12 * 3600, 300, 24 * 3600)


def ffmpeg_exe() -> str | None:
    candidates = [
        os.environ.get("FFMPEG_BIN", "").strip(),
        shutil.which("ffmpeg") or "",
        "/usr/local/bin/ffmpeg",
        "/usr/bin/ffmpeg",
    ]
    for path in candidates:
        if path and os.path.isfile(path) and os.access(path, os.X_OK):
            return path
    try:
        import imageio_ffmpeg

        path = imageio_ffmpeg.get_ffmpeg_exe()
        if path and os.path.isfile(path) and os.access(path, os.X_OK):
            return path
    except Exception:
        pass
    return None


def validate_bunny_child_url(url: str, host: str, guid: str) -> str:
    """Valida un URI HLS: HTTPS, stesso host Bunny, stesso GUID, niente trucchi."""
    raw = str(url or "").strip()
    parsed = urlparse(raw)
    expected_host = str(host or "").lower()
    if (
        parsed.scheme != "https"
        or (parsed.hostname or "").lower() != expected_host
        or not ent.BUNNY_HOST_RE.fullmatch(expected_host)
        or parsed.username is not None
        or parsed.password is not None
        or parsed.port not in (None, 443)
        or parsed.fragment
        or any(char.isspace() or ord(char) < 32 for char in raw)
        or not re.fullmatch(r"[0-9a-fA-F-]{36}", str(guid or ""))
        or not parsed.path.startswith(f"/{guid}/")
        or ".." in parsed.path.split("/")
        or "\\" in parsed.path
    ):
        raise RemuxUnavailable("URI HLS fuori dal video Bunny consentito")
    return raw


def _signed(url: str) -> str:
    signed, _expires = ent.maybe_sign_bunny_url(url)
    return signed


def _parse_attrs(value: str) -> dict:
    attrs = {}
    for key, raw in _ATTR_RE.findall(str(value or "")):
        attrs[key] = raw[1:-1] if len(raw) >= 2 and raw[0] == '"' else raw
    return attrs


def select_1440_variant(master_text: str, master_url: str, host: str, guid: str) -> dict:
    """Sceglie la variante classe 1440p e l'eventuale audio separato."""
    lines = [line.strip() for line in str(master_text or "").splitlines()]
    if not lines or lines[0] != "#EXTM3U":
        raise RemuxUnavailable("Master HLS non valido")

    audio_by_group: dict[str, list[dict]] = {}
    variants = []
    for index, line in enumerate(lines):
        if line.startswith("#EXT-X-MEDIA:"):
            attrs = _parse_attrs(line.split(":", 1)[1])
            if attrs.get("TYPE") != "AUDIO" or not attrs.get("URI"):
                continue
            audio_url = validate_bunny_child_url(
                urljoin(master_url, attrs["URI"]), host, guid)
            if not urlparse(audio_url).path.lower().endswith(".m3u8"):
                raise RemuxUnavailable("Playlist audio HLS non valida")
            audio_by_group.setdefault(attrs.get("GROUP-ID", ""), []).append({
                "url": audio_url,
                "default": attrs.get("DEFAULT", "").upper() == "YES",
                "autoselect": attrs.get("AUTOSELECT", "").upper() == "YES",
                "language": attrs.get("LANGUAGE", ""),
            })
        elif line.startswith("#EXT-X-STREAM-INF:"):
            attrs = _parse_attrs(line.split(":", 1)[1])
            resolution = re.fullmatch(r"(\d+)x(\d+)", attrs.get("RESOLUTION", ""))
            if not resolution:
                continue
            width, height = int(resolution.group(1)), int(resolution.group(2))
            class_height = rules.quality_class_height(width, height)
            uri = next(
                (candidate for candidate in lines[index + 1:]
                 if candidate and not candidate.startswith("#")),
                "",
            )
            if not uri:
                continue
            variant_url = validate_bunny_child_url(
                urljoin(master_url, uri), host, guid)
            if not urlparse(variant_url).path.lower().endswith(".m3u8"):
                raise RemuxUnavailable("Playlist variante HLS non valida")
            try:
                bandwidth = int(attrs.get("BANDWIDTH") or 0)
            except ValueError:
                bandwidth = 0
            variants.append({
                "url": variant_url,
                "width": width,
                "height": height,
                "class_height": class_height,
                "bandwidth": bandwidth,
                "audio_group": attrs.get("AUDIO", ""),
                "codecs": attrs.get("CODECS", ""),
            })

    # 2560x1440 e i master cinematografici 2560x1066 sono entrambi classe
    # 1440p. Una tolleranza minima copre arrotondamenti di larghezza, senza
    # etichettare 1080p o 2160p come 2K.
    candidates = [v for v in variants if abs(v["class_height"] - REMUX_HEIGHT) <= 8]
    if not candidates:
        raise RemuxUnavailable("Rendition HLS 1440p assente")
    variant = max(
        candidates,
        key=lambda v: (-abs(v["class_height"] - REMUX_HEIGHT), v["bandwidth"]),
    )
    audio_url = None
    if variant["audio_group"]:
        renditions = audio_by_group.get(variant["audio_group"]) or []
        if not renditions:
            raise RemuxUnavailable("Audio HLS separato non trovato")
        # Preferisci italiano se dichiarato, poi DEFAULT/AUTOSELECT.
        renditions.sort(key=lambda a: (
            0 if str(a.get("language") or "").lower().startswith("it") else 1,
            0 if a.get("default") else 1,
            0 if a.get("autoselect") else 1,
        ))
        audio_url = renditions[0]["url"]
    return {**variant, "audio_url": audio_url}


def sanitize_media_playlist(
    text: str,
    playlist_url: str,
    host: str,
    guid: str,
) -> str:
    """Ricostruisce una media playlist VOD con sole direttive e URI sicuri."""
    lines = [line.strip() for line in str(text or "").splitlines()]
    if not lines or lines[0] != "#EXTM3U":
        raise RemuxUnavailable("Media playlist HLS non valida")

    out = ["#EXTM3U"]
    segments = 0
    duration = 0.0
    ended = False
    pending_duration = None

    def safe_uri(raw_uri: str, *, playlist: bool = False, key: bool = False) -> str:
        url = validate_bunny_child_url(urljoin(playlist_url, raw_uri), host, guid)
        path = urlparse(url).path.lower()
        if playlist and not path.endswith(".m3u8"):
            raise RemuxUnavailable("URI playlist HLS non valido")
        if not playlist:
            extension = Path(path).suffix.lower()
            allowed = _SEGMENT_EXTENSIONS | ({".bin"} if key else set())
            if extension not in allowed:
                raise RemuxUnavailable("Estensione segmento HLS non consentita")
        return _signed(url)

    for line in lines[1:]:
        if not line:
            continue
        if line.startswith("#EXT-X-VERSION:"):
            version = line.split(":", 1)[1].strip()
            if version.isdigit() and 1 <= int(version) <= 10:
                out.append(f"#EXT-X-VERSION:{version}")
        elif line.startswith("#EXT-X-TARGETDURATION:"):
            value = line.split(":", 1)[1].strip()
            if value.isdigit() and 1 <= int(value) <= 3600:
                out.append(f"#EXT-X-TARGETDURATION:{value}")
        elif line.startswith("#EXT-X-MEDIA-SEQUENCE:"):
            value = line.split(":", 1)[1].strip()
            if value.isdigit():
                out.append(f"#EXT-X-MEDIA-SEQUENCE:{value}")
        elif line.startswith("#EXT-X-PLAYLIST-TYPE:"):
            value = line.split(":", 1)[1].strip().upper()
            if value in {"VOD", "EVENT"}:
                out.append(f"#EXT-X-PLAYLIST-TYPE:{value}")
        elif line.startswith("#EXT-X-MAP:"):
            attrs = _parse_attrs(line.split(":", 1)[1])
            if not attrs.get("URI"):
                raise RemuxUnavailable("Init segment HLS senza URI")
            rendered = f'#EXT-X-MAP:URI="{safe_uri(attrs["URI"])}"'
            if re.fullmatch(r"\d+@\d+", attrs.get("BYTERANGE", "")):
                rendered += f',BYTERANGE="{attrs["BYTERANGE"]}"'
            out.append(rendered)
        elif line.startswith("#EXT-X-KEY:"):
            attrs = _parse_attrs(line.split(":", 1)[1])
            method = attrs.get("METHOD", "NONE").upper()
            if method == "NONE":
                out.append("#EXT-X-KEY:METHOD=NONE")
            elif method == "AES-128" and attrs.get("URI"):
                rendered = f'#EXT-X-KEY:METHOD=AES-128,URI="{safe_uri(attrs["URI"], key=True)}"'
                iv = attrs.get("IV", "")
                if re.fullmatch(r"0[xX][0-9a-fA-F]+", iv):
                    rendered += f",IV={iv}"
                out.append(rendered)
            else:
                raise RemuxUnavailable("Cifratura HLS non supportata per il remux")
        elif line.startswith("#EXTINF:"):
            raw_duration = line[len("#EXTINF:"):].split(",", 1)[0].strip()
            try:
                pending_duration = float(raw_duration)
            except ValueError as exc:
                raise RemuxUnavailable("Durata segmento HLS non valida") from exc
            if not 0 < pending_duration <= 3600:
                raise RemuxUnavailable("Durata segmento HLS fuori intervallo")
            out.append(f"#EXTINF:{pending_duration:.6f},")
        elif line.startswith("#EXT-X-BYTERANGE:"):
            value = line.split(":", 1)[1].strip()
            if not re.fullmatch(r"\d+(@\d+)?", value):
                raise RemuxUnavailable("Byte range HLS non valido")
            out.append(f"#EXT-X-BYTERANGE:{value}")
        elif line in {"#EXT-X-DISCONTINUITY", "#EXT-X-GAP"}:
            out.append(line)
        elif line.startswith("#EXT-X-PROGRAM-DATE-TIME:"):
            value = line.split(":", 1)[1].strip()
            if re.fullmatch(r"[0-9T:\-+.:Z]+", value):
                out.append(f"#EXT-X-PROGRAM-DATE-TIME:{value}")
        elif line == "#EXT-X-ENDLIST":
            ended = True
            out.append(line)
        elif line.startswith("#"):
            # Direttive sconosciute/LL-HLS/session key: non passano a FFmpeg.
            if line.startswith(("#EXT-X-PART", "#EXT-X-SESSION-KEY",
                                "#EXT-X-RENDITION-REPORT", "#EXT-X-PRELOAD-HINT")):
                raise RemuxUnavailable("Playlist HLS non VOD o non supportata")
            continue
        else:
            if pending_duration is None:
                raise RemuxUnavailable("Segmento HLS senza durata")
            segments += 1
            duration += pending_duration
            pending_duration = None
            if segments > MAX_SEGMENTS or duration > MAX_DURATION_SECONDS:
                raise RemuxUnavailable("Playlist HLS oltre i limiti di sicurezza")
            out.append(safe_uri(line))

    if not ended or segments == 0:
        raise RemuxUnavailable("Playlist HLS non VOD o senza segmenti")
    return "\n".join(out) + "\n"


async def _fetch_playlist(client, url: str, host: str, guid: str, referer: str) -> str:
    validate_bunny_child_url(url, host, guid)
    signed_url = _signed(url)
    async with client.stream(
        "GET",
        signed_url,
        headers={"Referer": referer, "Accept-Encoding": "identity"},
        timeout=20,
        follow_redirects=False,
    ) as response:
        if response.status_code != 200:
            raise RemuxUnavailable(f"Playlist HLS HTTP {response.status_code}")
        content_type = str(response.headers.get("content-type") or "").lower()
        if content_type and not any(
            marker in content_type
            for marker in ("mpegurl", "text/plain", "application/octet-stream")
        ):
            raise RemuxUnavailable("Tipo playlist HLS non valido")
        body = bytearray()
        async for chunk in response.aiter_bytes(65536):
            body.extend(chunk)
            if len(body) > MAX_PLAYLIST_BYTES:
                raise RemuxUnavailable("Playlist HLS troppo grande")
    return body.decode("utf-8", "replace")


async def resolve_1440(client, row: dict, referer: str) -> dict:
    """Risolve e valida master/variante/audio; nessun URL va al browser."""
    ref = ent.bunny_video_ref(row.get("hls_url") or "")
    if not ref:
        raise RemuxUnavailable("Sorgente Bunny non valida")
    host, guid = ref
    master_url = f"https://{host}/{guid}/playlist.m3u8"
    master = await _fetch_playlist(client, master_url, host, guid, referer)
    variant = select_1440_variant(master, master_url, host, guid)
    video_text = await _fetch_playlist(
        client, variant["url"], host, guid, referer)
    video_playlist = sanitize_media_playlist(
        video_text, variant["url"], host, guid)
    audio_playlist = None
    if variant.get("audio_url"):
        audio_text = await _fetch_playlist(
            client, variant["audio_url"], host, guid, referer)
        audio_playlist = sanitize_media_playlist(
            audio_text, variant["audio_url"], host, guid)
    return {
        "host": host,
        "guid": guid,
        "title": row.get("title"),
        "height": REMUX_HEIGHT,
        "kind": "hls_remux",
        "label": "2K",
        "width": variant["width"],
        "source_height": variant["height"],
        "class_height": variant["class_height"],
        "video_playlist": video_playlist,
        "audio_playlist": audio_playlist,
    }


def ffmpeg_command(executable: str, video_playlist: Path,
                   audio_playlist: Path | None, referer: str) -> list[str]:
    """Comando FFmpeg senza shell: input locali sanitizzati, output pipe."""
    headers = f"headers='Referer: {referer}':max_redirects=0"
    command = [
        executable,
        "-nostdin",
        "-hide_banner",
        "-loglevel", "error",
        "-protocol_whitelist", "file,https,tls,tcp,crypto",
        "-allowed_extensions", "ALL",
        "-seg_format_options", headers,
        "-rw_timeout", "30000000",
        "-i", str(video_playlist),
    ]
    if audio_playlist is not None:
        command.extend([
            "-protocol_whitelist", "file,https,tls,tcp,crypto",
            "-allowed_extensions", "ALL",
            "-seg_format_options", headers,
            "-rw_timeout", "30000000",
            "-i", str(audio_playlist),
        ])
    command.extend(["-map", "0:v:0"])
    if audio_playlist is not None:
        command.extend(["-map", "1:a:0"])
    else:
        command.extend(["-map", "0:a?"])
    command.extend([
        "-c", "copy",
        "-bsf:a", "aac_adtstoasc",
        "-movflags", "+frag_keyframe+empty_moov+default_base_moof",
        "-frag_duration", "4000000",
        "-f", "mp4",
        "pipe:1",
    ])
    return command


def write_temp_playlists(resolved: dict):
    """Crea playlist locali temporanee; il chiamante pulisce la directory."""
    temp_dir = tempfile.TemporaryDirectory(prefix="flixit-2k-")
    root = Path(temp_dir.name)
    video_path = root / "video.m3u8"
    video_path.write_text(resolved["video_playlist"], encoding="utf-8")
    audio_path = None
    if resolved.get("audio_playlist"):
        audio_path = root / "audio.m3u8"
        audio_path.write_text(resolved["audio_playlist"], encoding="utf-8")
    for path in (video_path, audio_path):
        if path is not None:
            try:
                path.chmod(0o600)
            except OSError:
                pass
    return temp_dir, video_path, audio_path
