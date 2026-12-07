"""TMDB finto per le prove di memoria e di durata (mai usato in produzione).

Risponde ai percorsi che il backend chiama davvero con JSON della stessa forma di TMDB.
Le dimensioni sono tarate su risposte reali misurate il 5 dicembre 2026 attraverso il proxy del sito:
  - film piccolo (Sintel, con crediti e piattaforme): ~34 KB
  - serie (Il Trono di Spade): ~48 KB
  - blockbuster (Avengers: Endgame, 103 attori e 615 tecnici): ~243 KB
Ogni ID produce sempre la stessa risposta; circa un titolo su dieci ha i crediti di un blockbuster.

Avvio: uvicorn tools.stress.fake_tmdb:app --port 8090   (dalla cartella backend)
Ritardo opzionale: FAKE_TMDB_DELAY_MS; percentuale di errori 5xx: FAKE_TMDB_ERROR_PCT.
"""
import asyncio
import copy
import json
import os
import random
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

app = FastAPI()
BASE = json.loads((Path(__file__).parent / "fixtures" / "movie_detail.json").read_text())
CAST, CREW = BASE["credits"]["cast"], BASE["credits"]["crew"]
DELAY = int(os.environ.get("FAKE_TMDB_DELAY_MS", "40")) / 1000
ERROR_PCT = float(os.environ.get("FAKE_TMDB_ERROR_PCT", "0"))
calls = {"total": 0}


def people(template, count, start):
    out = []
    for i in range(count):
        row = dict(template[i % len(template)])
        row["id"] = start + i
        row["name"] = f"Persona {start + i}"
        row["credit_id"] = f"{start:08x}{i:016x}"
        out.append(row)
    return out


def detail(kind: str, tmdb_id: int, append: str) -> dict:
    rnd = random.Random(tmdb_id)
    data = copy.deepcopy(BASE)
    data.pop("credits", None)
    if "watch/providers" not in append:
        data.pop("watch/providers", None)
    data["id"] = tmdb_id
    if kind == "tv":
        data["name"] = data.pop("title", f"Serie {tmdb_id}")
        data["first_air_date"] = data.pop("release_date", "2010-01-01")
    else:
        data["title"] = f"Film {tmdb_id}"
    data["overview"] = f"Trama del titolo {tmdb_id}. " * rnd.randint(3, 12)
    if "credits" in append:
        blockbuster = rnd.random() < 0.1
        cast = 100 if blockbuster else rnd.randint(5, 60)
        crew = 600 if blockbuster else rnd.randint(5, 160)
        data["credits"] = {"cast": people(CAST, cast, tmdb_id * 1000), "crew": people(CREW, crew, tmdb_id * 1000 + 700)}
    if "videos" in append:
        data["videos"] = {"results": [{"key": f"k{tmdb_id}{i}", "site": "YouTube", "type": "Trailer", "iso_639_1": "it"} for i in range(rnd.randint(1, 8))]}
    if "images" in append:
        data["images"] = {"logos": [{"file_path": f"/l{tmdb_id}{i}.png", "iso_639_1": "it"} for i in range(rnd.randint(1, 10))],
                          "backdrops": [{"file_path": f"/b{tmdb_id}{i}.jpg", "iso_639_1": None} for i in range(rnd.randint(5, 40))]}
    return data


def listing(seed: str, page: int) -> dict:
    rnd = random.Random(f"{seed}:{page}")
    results = []
    for _ in range(20):
        tid = rnd.randint(100, 900_000)
        results.append({"id": tid, "title": f"Film {tid}", "name": f"Serie {tid}", "media_type": rnd.choice(["movie", "tv"]),
                        "poster_path": f"/p{tid}.jpg", "backdrop_path": f"/b{tid}.jpg", "overview": "Trama. " * 20,
                        "genre_ids": [18, 28], "original_language": "en", "origin_country": ["US"],
                        "release_date": "2024-05-01", "first_air_date": "2024-05-01", "vote_average": 7.1,
                        "vote_count": 900, "popularity": rnd.random() * 500})
    return {"page": page, "results": results, "total_pages": 500, "total_results": 10000}


@app.get("/{path:path}")
async def any_path(path: str, request: Request):
    calls["total"] += 1
    if DELAY:
        await asyncio.sleep(DELAY)
    if ERROR_PCT and random.random() * 100 < ERROR_PCT:
        return JSONResponse({"status_code": 34}, status_code=503)
    q = request.query_params
    parts = path.strip("/").split("/")
    append = q.get("append_to_response", "")
    page = int(q.get("page", "1") or 1)
    if parts[0] == "__calls":
        return calls
    if parts[0] in ("movie", "tv") and len(parts) >= 2 and parts[1].isdigit():
        tid = int(parts[1])
        if len(parts) == 2:
            return detail(parts[0], tid, append)
        tail = parts[2]
        if tail == "watch" or tail == "watch/providers":
            return {"id": tid, "results": BASE.get("watch/providers", {}).get("results", {})}
        if tail in ("videos", "images", "credits", "release_dates", "content_ratings", "external_ids", "keywords"):
            return {"id": tid, **{k: v for k, v in detail(parts[0], tid, tail).items() if k == tail}, "results": []}
        if tail == "season":
            return {"id": tid, "season_number": int(parts[3]) if len(parts) > 3 else 1,
                    "episodes": [{"episode_number": i, "name": f"Episodio {i}", "overview": "Trama. " * 15, "still_path": f"/s{i}.jpg"} for i in range(1, 11)]}
        return listing(path, page)
    if parts[0] == "genre":
        return {"genres": [{"id": 28, "name": "Azione"}, {"id": 18, "name": "Dramma"}, {"id": 35, "name": "Commedia"}]}
    if parts[0] == "configuration":
        return {"images": {"secure_base_url": "https://image.tmdb.org/t/p/"}}
    return listing(path + json.dumps(sorted(q.items())), page)
