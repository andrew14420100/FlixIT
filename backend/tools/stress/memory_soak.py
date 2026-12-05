"""Prova di memoria e di durata del backend, in un ambiente isolato (CI), mai contro il sito pubblico.

Avvia il backend come su Render (uvicorn, un solo worker) puntato a un TMDB finto e a un MongoDB di prova,
genera traffico e misura ogni 5 secondi la memoria residente (RSS) del processo.

Profili di traffico (combinabili):
  --crawler-rps N   richieste SEO /api/public/seo/movie/{id} su titoli sempre diversi, come i crawler
                    osservati nei log del 5 dicembre (una ogni ~2 s in produzione);
  --user-rps N      navigazione: home, righe, ricerca, schede (proxy TMDB con crediti), stagioni, trailer.

Uscita: <out>/campioni.csv e <out>/riepilogo.json. Esce con codice 1 se l'RSS supera --limit-mib.
"""
import argparse
import asyncio
import csv
import json
import os
import random
import signal
import statistics
import subprocess
import sys
import time
from pathlib import Path

import httpx
import psutil

BACKEND = Path(__file__).resolve().parents[2]
WORDS = ["amore", "guerra", "notte", "casa", "mare", "dune", "matrix", "re", "città", "spazio", "padre", "sole"]


def rss_mib(proc: psutil.Process) -> float:
    total = proc.memory_info().rss
    for child in proc.children(recursive=True):
        try:
            total += child.memory_info().rss
        except psutil.Error:
            pass
    return total / 1024 / 1024


class Stats:
    def __init__(self):
        self.count = 0
        self.by_status = {}
        self.errors = 0
        self.lat = {}
        self.slow = []
        self.t0 = time.monotonic()
        self.step = None
        self.steps = {}

    def add(self, kind, status, ms, url=""):
        if self.step is not None:
            bucket = self.steps.setdefault(self.step, {"n": 0, "errori": 0, "ms": []})
            bucket["n"] += 1
            bucket["ms"].append(ms)
            if status == "exc" or (isinstance(status, int) and status >= 500):
                bucket["errori"] += 1
        if ms > 3000 and len(self.slow) < 2000:
            self.slow.append({"t": round(time.monotonic() - self.t0 - ms / 1000, 1), "tipo": kind, "url": url,
                              "ms": round(ms), "stato": status})
        self.count += 1
        self.by_status[str(status)] = self.by_status.get(str(status), 0) + 1
        if status == "exc" or (isinstance(status, int) and status >= 500):
            self.errors += 1
        self.lat.setdefault(kind, []).append(ms)


async def hit(client, stats, kind, url):
    start = time.perf_counter()
    try:
        r = await client.get(url)
        await r.aread()
        status = r.status_code
    except Exception:
        status = "exc"
    stats.add(kind, status, (time.perf_counter() - start) * 1000, url)


def user_url(rnd):
    tid = rnd.randint(100, 600_000)
    kind = rnd.choice(["movie", "tv"])
    choice = rnd.random()
    if choice < 0.15:
        return "home", rnd.choice(["/api/public/homepage/trending", "/api/public/homepage/latest", "/api/public/top10",
                                   "/api/public/hero", "/api/public/sections/data", "/api/public/menu"])
    if choice < 0.30:
        return "righe", f"/api/public/tmdb/popular/{kind}?page={rnd.randint(1, 30)}"
    if choice < 0.42:
        return "ricerca", f"/api/public/search?q={rnd.choice(WORDS)}{rnd.randint(0, 999)}"
    if choice < 0.70:
        return "scheda", f"/api/tmdb/{kind}/{tid}?append_to_response=credits,videos,images,watch/providers"
    if choice < 0.80:
        return "trailer", f"/api/public/trailer/{kind}/{tid}"
    if choice < 0.90:
        return "archivio", f"/api/public/archive?page={rnd.randint(1, 20)}"
    return "seo-utente", f"/api/public/seo/{kind}/{rnd.randint(100, 2000)}"


def rates_at(elapsed, ramp, user_rps):
    """Ritmo degli utenti nel momento dato: costante, oppure a gradini (--ramp "60:2,60:5,...")."""
    if not ramp:
        return user_rps, None
    t = 0.0
    for i, (seconds, rps) in enumerate(ramp):
        t += seconds
        if elapsed < t:
            return rps, i
    return ramp[-1][1], len(ramp) - 1


async def traffic(base, duration, crawler_rps, user_rps, stats, stop, ramp=None):
    limits = httpx.Limits(max_connections=64)
    async with httpx.AsyncClient(base_url=base, timeout=30, limits=limits) as client:
        pending = set()
        rnd = random.Random(7)
        next_id = 10_000
        start = time.monotonic()
        tick = 0.1
        acc_c = acc_u = 0.0
        while time.monotonic() - start < duration and not stop.is_set():
            current, step = rates_at(time.monotonic() - start, ramp, user_rps)
            stats.step = step
            acc_c += crawler_rps * tick
            acc_u += current * tick
            while acc_c >= 1:
                acc_c -= 1
                next_id += 1
                pending.add(asyncio.create_task(hit(client, stats, "crawler-seo", f"/api/public/seo/movie/{next_id}")))
            while acc_u >= 1:
                acc_u -= 1
                kind, url = user_url(rnd)
                pending.add(asyncio.create_task(hit(client, stats, kind, url)))
            pending = {t for t in pending if not t.done()}
            await asyncio.sleep(tick)
        if pending:
            await asyncio.wait(pending, timeout=60)


async def sampler(proc, out_rows, stats, stop, started):
    while not stop.is_set():
        try:
            out_rows.append({"t": round(time.monotonic() - started, 1), "rss_mib": round(rss_mib(proc), 1),
                             "cpu": proc.cpu_percent(None), "richieste": stats.count, "errori": stats.errors})
        except psutil.Error:
            out_rows.append({"t": round(time.monotonic() - started, 1), "rss_mib": -1, "cpu": 0,
                             "richieste": stats.count, "errori": stats.errors})
        await asyncio.sleep(5)


async def wait_ready(base, proc, timeout=180):
    async with httpx.AsyncClient(base_url=base, timeout=5) as client:
        start = time.monotonic()
        while time.monotonic() - start < timeout:
            if proc.poll() is not None:
                raise SystemExit("il backend si è chiuso durante l'avvio")
            try:
                if (await client.get("/api/health")).status_code == 200:
                    return time.monotonic() - start
            except httpx.HTTPError:
                pass
            await asyncio.sleep(1)
    raise SystemExit("backend non pronto")


def pct(values, q):
    if not values:
        return None
    values = sorted(values)
    return round(values[min(len(values) - 1, int(len(values) * q))], 1)


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--duration", type=int, default=300)
    ap.add_argument("--crawler-rps", type=float, default=0)
    ap.add_argument("--user-rps", type=float, default=0)
    ap.add_argument("--limit-mib", type=float, default=350)
    ap.add_argument("--port", type=int, default=8011)
    ap.add_argument("--out", required=True)
    ap.add_argument("--label", default="")
    ap.add_argument("--ramp", default="", help='gradini "secondi:richieste_al_secondo,..." per la navigazione')
    args = ap.parse_args()
    ramp = [tuple(float(x) for x in part.split(":")) for part in args.ramp.split(",") if part] or None
    if ramp:
        args.duration = int(sum(sec for sec, _ in ramp))
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "PYTHONUNBUFFERED": "1"}
    log = open(out / "backend.log", "w")
    proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", str(args.port),
                             "--workers", "1"], cwd=BACKEND, env=env, stdout=log, stderr=subprocess.STDOUT)
    base = f"http://127.0.0.1:{args.port}"
    rows, stats, stop = [], Stats(), asyncio.Event()
    try:
        ready_s = await wait_ready(base, proc)
        ps = psutil.Process(proc.pid)
        ps.cpu_percent(None)
        await asyncio.sleep(10)  # warm-up della home (job di avvio)
        idle = rss_mib(ps)
        started = time.monotonic()
        stats.t0 = started
        sam = asyncio.create_task(sampler(ps, rows, stats, stop, started))
        await traffic(base, args.duration, args.crawler_rps, args.user_rps, stats, stop, ramp)
        await asyncio.sleep(20)  # la memoria si assesta dopo le ultime risposte
        stop.set()
        await sam
        alive = proc.poll() is None
    finally:
        stop.set()
        proc.send_signal(signal.SIGTERM)
        try:
            proc.wait(20)
        except subprocess.TimeoutExpired:
            proc.kill()
        log.close()
    with open(out / "campioni.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["t", "rss_mib", "cpu", "richieste", "errori"])
        w.writeheader()
        w.writerows(rows)
    rss = [r["rss_mib"] for r in rows if r["rss_mib"] > 0]
    half = rss[len(rss) // 2:] or rss
    summary = {
        "etichetta": args.label, "durata_s": args.duration, "crawler_rps": args.crawler_rps, "user_rps": args.user_rps,
        "avvio_s": round(ready_s, 1), "rss_avvio_mib": round(idle, 1), "rss_max_mib": max(rss) if rss else None,
        "rss_finale_mib": rss[-1] if rss else None,
        "rss_media_seconda_meta_mib": round(statistics.mean(half), 1) if half else None,
        "processo_vivo_alla_fine": alive, "richieste": stats.count, "errori_5xx_o_rete": stats.errors,
        "stati": stats.by_status,
        "latenza_ms": {k: {"p50": pct(v, .5), "p95": pct(v, .95), "n": len(v)} for k, v in sorted(stats.lat.items())},
        "limite_mib": args.limit_mib,
        "gradini": [{"richieste_al_secondo": ramp[i][1], "durata_s": ramp[i][0], "richieste": b["n"], "errori": b["errori"],
                     "p50_ms": pct(b["ms"], .5), "p95_ms": pct(b["ms"], .95), "p99_ms": pct(b["ms"], .99)}
                    for i, b in sorted(stats.steps.items())] if ramp else None,
    }
    (out / "lente.json").write_text(json.dumps(stats.slow, indent=1, ensure_ascii=False))
    (out / "riepilogo.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False))
    print(json.dumps(summary, indent=2, ensure_ascii=False))
    if not alive or (rss and max(rss) > args.limit_mib):
        sys.exit(1)


if __name__ == "__main__":
    asyncio.run(main())
