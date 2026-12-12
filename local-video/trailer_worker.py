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


def process(job, host, referer, state_dir, public_dir):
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
        with tempfile.TemporaryDirectory(prefix="job-", dir=state_dir) as work:
            output = Path(work) / "trailer.mp4"
            generate(job["url"], output, referer, job["duration"])
            output.chmod(0o644)
            output.replace(public_dir / f"{artifact}.mp4")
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
    state_dir = Path(os.environ["STATE_DIRECTORY"])
    public_dir = state_dir / "public"
    public_dir.mkdir(exist_ok=True, mode=0o755)
    client = build_opener(NoRedirect())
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
        result = process(job, host, referer, state_dir, public_dir)
        for attempt in range(10):
            try:
                api_request(client, api, token, "PUT", f"/{source_id}", {"artifact": artifact, **result})
                logger.info("Montaggio %s: %s", source_id, result["state"])
                break
            except HTTPError as exc:
                if exc.code in (404, 409):
                    (public_dir / f"{artifact}.mp4").unlink(missing_ok=True)
                    break
            except (URLError, OSError, ValueError):
                pass
            logger.warning("Impossibile aggiornare il montaggio %s (tentativo %s)", source_id, attempt + 1)
            time.sleep(30)


if __name__ == "__main__":
    main()
