#!/usr/bin/env python3
"""Elabora un trailer alla volta fuori dal processo web."""
import json
import logging
import os
import re
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from auto_trailer import generate

logger = logging.getLogger("trailer_worker")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def api_request(client, api, token, method, path, body=None):
    request = Request(
        f"{api}/api/internal/generated-trailers{path}",
        data=json.dumps(body).encode() if body is not None else None,
        method=method,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    with client.open(request, timeout=20) as response:
        return json.load(response)


def store_artifact(client, storage, key, artifact, output=None):
    url = f"{storage}/{artifact}.mp4"
    if output is None:
        request = Request(url, method="DELETE", headers={"AccessKey": key})
        with client.open(request, timeout=30):
            return
    with output.open("rb") as media:
        request = Request(url, data=media, method="PUT", headers={
            "AccessKey": key,
            "Content-Type": "video/mp4",
            "Content-Length": str(output.stat().st_size),
        })
        with client.open(request, timeout=120) as response:
            if response.status != 201:
                raise RuntimeError("Caricamento su Bunny Storage non confermato.")


def process(job, host, referer, publish):
    url = urlsplit(job["url"])
    if (
        url.scheme != "https"
        or url.netloc.lower() != host
        or url.fragment
        or not re.fullmatch(r"/[0-9a-fA-F-]{36}/playlist\.m3u8", url.path)
        or job["duration"] not in (60, 90, 120)
    ):
        return {"state": "failed", "error": "processing"}
    artifact = job["artifact"]
    try:
        with tempfile.TemporaryDirectory(prefix="flixit-trailer-") as work:
            output = Path(work) / "trailer.mp4"
            generate(job["url"], output, referer, job["duration"])
            publish(artifact, output)
        return {"state": "ready"}
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as exc:
        # Non includere dettagli che potrebbero contenere gli URL firmati.
        logger.warning("Montaggio %s non riuscito (%s)", job["id"], type(exc).__name__)
        error = "source_short" if str(exc).startswith("Sorgente troppo breve") else "processing"
        return {"state": "failed", "error": error}


def main():
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    api = os.environ["FLIXIT_TRAILER_API_ORIGIN"].rstrip("/")
    token = os.environ["FLIXIT_TRAILER_WORKER_TOKEN"]
    host = os.environ["FLIXIT_TRAILER_BUNNY_HOST"].strip().lower()
    referer = os.environ["FLIXIT_TRAILER_REFERER"]
    if not api.startswith("https://") or not token or not re.fullmatch(r"[a-z0-9-]+\.b-cdn\.net", host):
        raise SystemExit("Configurazione del worker trailer non valida.")
    endpoint = os.environ["FLIXIT_TRAILER_STORAGE_HOST"].strip().lower()
    zone = os.environ["FLIXIT_TRAILER_STORAGE_ZONE"].strip()
    key = os.environ["FLIXIT_TRAILER_STORAGE_KEY"]
    if not re.fullmatch(r"(?:[a-z]{2}\.)?storage\.bunnycdn\.com", endpoint) or not re.fullmatch(r"[a-z0-9-]+", zone) or not key:
        raise SystemExit("Configurazione Bunny Storage non valida.")
    storage = f"https://{endpoint}/{zone}"
    client = build_opener(NoRedirect())

    def publish(artifact, output):
        store_artifact(client, storage, key, artifact, output)

    while True:
        try:
            job = api_request(client, api, token, "POST", "/claim").get("job")
        except (URLError, OSError, ValueError):
            logger.warning("Coda dei trailer non raggiungibile")
            time.sleep(30)
            continue
        if not job:
            time.sleep(15)
            continue
        artifact = job["artifact"]
        source_id = job["id"]
        if not re.fullmatch(r"[a-f0-9]{32}", artifact) or not re.fullmatch(r"[a-f0-9]{24}", source_id):
            time.sleep(15)
            continue
        result = process(job, host, referer, publish)
        for attempt in range(10):
            try:
                api_request(client, api, token, "PUT", f"/{source_id}", {"artifact": artifact, **result})
                logger.info("Montaggio %s: %s", source_id, result["state"])
                break
            except HTTPError as exc:
                if exc.code in (404, 409):
                    if result["state"] == "ready":
                        try:
                            store_artifact(client, storage, key, artifact)
                        except (URLError, OSError):
                            logger.warning("Impossibile rimuovere il montaggio scaduto %s", source_id)
                    break
            except (URLError, OSError, ValueError):
                pass
            logger.warning("Impossibile aggiornare il montaggio %s (tentativo %s)", source_id, attempt + 1)
            time.sleep(30)


if __name__ == "__main__":
    main()
