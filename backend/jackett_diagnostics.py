"""Admin-only Jackett connectivity probe, not a torrent search provider.

Configure FLIXIT_JACKETT_URL and FLIXIT_JACKETT_API_KEY on the backend.
No search, download, magnet import, or automatic catalog association is
implemented here. Existing source verification remains unchanged.
"""
import asyncio
import http.client
import os
import re
from urllib.parse import urlencode, urlsplit

_MAX_BYTES = 128 * 1024
_CAPS_PATH = "/api/v2.0/indexers/all/results/torznab/api"


def _configuration():
    origin = os.environ.get("FLIXIT_JACKETT_URL", "").strip()
    key = os.environ.get("FLIXIT_JACKETT_API_KEY", "").strip()
    if not origin or not key:
        return None, None, "not_configured"
    try:
        parts = urlsplit(origin)
        if (parts.scheme != "https" or not parts.hostname or parts.username
                or parts.password or parts.port not in (None, 443)
                or parts.path not in ("", "/") or parts.query or parts.fragment):
            return None, None, "invalid_configuration"
    except ValueError:
        return None, None, "invalid_configuration"
    return parts.hostname, key, None


def _probe(host, key):
    # Direct TLS connection; no redirect, no URL or credentials returned/logged.
    conn = http.client.HTTPSConnection(host, timeout=8)
    try:
        target = _CAPS_PATH + "?" + urlencode({"t": "caps", "apikey": key})
        conn.request("GET", target, headers={"Accept": "application/xml, text/xml"})
        response = conn.getresponse()
        if response.status in (401, 403):
            return "access_denied"
        if response.status != 200:
            return "unexpected_http_status"
        body = response.read(_MAX_BYTES + 1)
        if len(body) > _MAX_BYTES:
            return "unexpected_response"
        if not re.match(rb"^\s*(?:<\?xml[^?]*\?>\s*)?<caps(?:\s|>)", body):
            return "unexpected_response"
        return "capabilities_reachable"
    except (OSError, http.client.HTTPException, ValueError):
        return "unreachable"
    finally:
        conn.close()


async def connection_status():
    host, key, problem = _configuration()
    if problem:
        return {"configured": False, "status": problem}
    try:
        status = await asyncio.wait_for(asyncio.to_thread(_probe, host, key), timeout=12)
    except asyncio.TimeoutError:
        status = "unreachable"
    return {"configured": True, "status": status}
