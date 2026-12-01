import os
import re
import json
from pathlib import Path
from urllib.request import urlopen
from urllib.parse import urlencode

try:
    from dotenv import load_dotenv
    load_dotenv("/app/backend/.env")
except ImportError:
    pass

def normalize(value):
    return " ".join(re.findall(r"\w+", value.casefold()))

def identify(filename):
    key = os.getenv("TMDB_API_KEY")
    if not key:
        return None

    name = Path(filename).stem
    episode = re.search(r"S\d+E\d+", name, re.I)
    media = "tv" if episode else "movie"

    title = re.split(
        r"\(\d{4}\)|S\d+E\d+",
        name, maxsplit=1, flags=re.I
    )[0].strip(" ._-")

    if not title:
        return None

    params = urlencode({
        "api_key": key,
        "query": title,
        "language": "it-IT",
        "include_adult": "false"
    })

    try:
        url = f"https://api.themoviedb.org/3/search/{media}?{params}"

        with urlopen(url, timeout=15) as response:
            data = json.load(response)

        if data.get("total_pages", 0) > 1:
            return None

        matches = [
            item for item in data.get("results", [])
            if normalize(title) in {
                normalize(item.get(field) or "")
                for field in (
                    "title", "name",
                    "original_title", "original_name"
                )
            }
        ]

        if len(matches) == 1:
            return str(matches[0]["id"])

    except Exception:
        return None

    return None
