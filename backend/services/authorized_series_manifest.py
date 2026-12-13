"""Read-only planning for explicitly licensed series manifests.

No network requests, scraping, Bunny uploads, or database writes occur here.
"""
from urllib.parse import urlsplit


MAX_EPISODES = 2000
VIDEO_SUFFIXES = (".mp4", ".mkv", ".mov", ".webm", ".m4v")


def _text(value, label, max_length=200):
    if not isinstance(value, str) or not value.strip() or len(value) > max_length:
        raise ValueError(f"{label}: testo obbligatorio (max {max_length})")
    return value.strip()


def _integer(value, label, minimum, maximum):
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValueError(f"{label}: numero intero fuori intervallo")
    return value


def preview_manifest(payload, allowed_hosts):
    """Validate a publisher-provided JSON manifest; never fetch URLs.

    The exact host allowlist is configured by the service operator, not the
    request. A rights reference is required but is not proof of a license.
    """
    if not isinstance(payload, dict):
        raise ValueError("Manifest JSON non valido")
    hosts = {h.strip().lower() for h in allowed_hosts.split(",") if h.strip()}
    if not hosts:
        raise ValueError("Nessuna sorgente video autorizzata configurata")
    tmdb_id = _integer(payload.get("tmdb_id"), "tmdb_id", 1, 2147483647)
    title = _text(payload.get("title"), "title")
    _text(payload.get("rights_reference"), "rights_reference", 500)
    rows = payload.get("episodes")
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_EPISODES:
        raise ValueError(f"episodes: richiesti da 1 a {MAX_EPISODES} episodi")
    seen = set()
    result = []
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("Episodio non valido")
        season = _integer(row.get("season"), "season", 0, 999)
        episode = _integer(row.get("episode"), "episode", 1, 9999)
        key = (season, episode)
        if key in seen:
            raise ValueError(f"Episodio duplicato: S{season:02d}E{episode:02d}")
        seen.add(key)
        name = _text(row.get("title"), "episode.title")
        url = _text(row.get("url"), "episode.url", 2048)
        try:
            parts = urlsplit(url)
            valid = (
                parts.scheme == "https"
                and parts.hostname in hosts
                and parts.port in (None, 443)
                and not parts.username and not parts.password
                and not parts.query and not parts.fragment
                and parts.path.lower().endswith(VIDEO_SUFFIXES)
                and not any(c.isspace() or ord(c) < 32 for c in url)
            )
        except ValueError:
            valid = False
        if not valid:
            raise ValueError(f"S{season:02d}E{episode:02d}: URL video non ammesso")
        result.append({"season": season, "episode": episode,
                       "title": name, "source_host": parts.hostname})
    result.sort(key=lambda item: (item["season"], item["episode"]))
    return {"mode": "preview", "tmdb_id": tmdb_id, "title": title,
            "episodes": result, "total": len(result),
            "uploads_started": 0, "rights_verified": False}
