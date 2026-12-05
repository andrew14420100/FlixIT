"""Monitoraggio delle prime 24 ore dopo una pubblicazione: un campione per esecuzione, in sola lettura.

Finestra: dal commit in testa a `produzione` (data del commit) per 24 ore; fuori finestra non fa nulla.
Per ogni campione registra stato e tempi di backend e sito, memoria (rss_mib da /api/health/ready), avvio del
processo (campo «avviato» di /api/health) e controlli di fumo. Confronta con il campione precedente: se il
processo è ripartito senza una nuova distribuzione, è un riavvio da esaminare (crash o memoria).

Ambiente: GH_TOKEN, REPO, SITE, BACKEND, STORICO (file .jsonl dei campioni), GITHUB_STEP_SUMMARY.
Uscita 1 se il campione ha anomalie gravi (così GitHub avvisa il proprietario), 0 altrimenti.
"""
import json
import os
import re
import statistics
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

FINESTRA = timedelta(hours=24)
RSS_ATTENZIONE, RSS_GRAVE = 380, 460          # MiB; il piano gratuito ha 512 MiB
LENTO_S = 8.0
# Attraverso il sito (proxy Cloudflare → Render), come li usa un visitatore.
FUMO = [
    "/api/public/home-bootstrap-fast",
    "/api/tmdb/genre/movie/list",
    "/api/public/seo/movie/603",
    "/api/public/sitemap.xml",
]


def gh(path):
    out = subprocess.run(["gh", "api", path], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def chiama(url, timeout=30):
    inizio = time.monotonic()
    req = urllib.request.Request(url, headers={"User-Agent": "dg-monitoraggio", "Cache-Control": "no-cache"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            corpo = r.read()
            return r.status, round(time.monotonic() - inizio, 2), corpo.decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, round(time.monotonic() - inizio, 2), ""
    except OSError as e:
        return 0, round(time.monotonic() - inizio, 2), e.__class__.__name__


def main():
    repo = os.environ["REPO"]
    site = os.environ.get("SITE", "https://doveguardarlo.eu")
    backend = os.environ.get("BACKEND", "https://flixit-backend.onrender.com")
    storico = os.environ.get("STORICO", "monitoraggio.jsonl")
    riepilogo = os.environ.get("GITHUB_STEP_SUMMARY", os.devnull)

    testa = gh(f"repos/{repo}/commits/produzione")
    sha = testa["sha"]
    pubblicato = datetime.fromisoformat(testa["commit"]["committer"]["date"].replace("Z", "+00:00"))
    ora = datetime.now(timezone.utc)
    if ora - pubblicato > FINESTRA + timedelta(minutes=45):
        print(f"fuori finestra: produzione {sha[:8]} pubblicato il {pubblicato:%d/%m %H:%M} UTC")
        return 0
    trascorse = round((ora - pubblicato).total_seconds() / 3600, 2)

    gravi, avvisi = [], []
    c = {"ora": ora.isoformat(timespec="seconds"), "commit": sha, "ore": trascorse}

    code, t, corpo = chiama(f"{backend}/api/health")
    c["health"] = {"stato": code, "s": t}
    salute = {}
    if code == 200:
        try:
            salute = json.loads(corpo)
        except ValueError:
            pass
    else:
        gravi.append(f"/api/health risponde {code}")
    c["avviato"] = salute.get("avviato")
    dichiarato = salute.get("commit")
    if dichiarato and dichiarato != sha:
        gravi.append(f"il backend serve {dichiarato[:8]}, produzione è {sha[:8]}")

    code, t, corpo = chiama(f"{backend}/api/health/ready")
    pronto = {}
    if code == 200:
        try:
            pronto = json.loads(corpo)
        except ValueError:
            pass
    c["ready"] = {"stato": code, "s": t, "esito": pronto.get("status"), "rss_mib": pronto.get("rss_mib"),
                  "controlli": pronto.get("checks")}
    rss = pronto.get("rss_mib")
    if code != 200:
        gravi.append(f"/api/health/ready risponde {code}")
    elif pronto.get("status") != "ready":
        avvisi.append(f"ready: {pronto.get('status')} {pronto.get('checks')}")
    if isinstance(rss, (int, float)):
        if rss >= RSS_GRAVE:
            gravi.append(f"memoria {rss} MiB (soglia grave {RSS_GRAVE})")
        elif rss >= RSS_ATTENZIONE:
            avvisi.append(f"memoria {rss} MiB (soglia di attenzione {RSS_ATTENZIONE})")

    code, t, corpo = chiama(f"{site}/?monitoraggio={int(time.time())}")
    c["sito"] = {"stato": code, "s": t}
    if code != 200:
        gravi.append(f"il sito risponde {code}")
    m = re.search(r'name="dg-commit" content="([0-9a-f]*)"', corpo)
    if m and m.group(1) and m.group(1) != sha:
        gravi.append(f"il sito serve la build di {m.group(1)[:8]}")

    c["fumo"] = {}
    for percorso in FUMO:
        code, t, _ = chiama(site + percorso)
        c["fumo"][percorso] = {"stato": code, "s": t}
        if code >= 500 or code == 0:
            gravi.append(f"{percorso}: {code or 'nessuna risposta'}")
        elif code != 200:
            avvisi.append(f"{percorso}: {code}")
        elif t > LENTO_S:
            avvisi.append(f"{percorso}: {t} s")

    # Riavvii: confronto con il campione precedente dello stesso commit.
    precedenti = []
    if os.path.exists(storico):
        with open(storico) as fh:
            precedenti = [json.loads(r) for r in fh if r.strip()]
    stesso = [p for p in precedenti if p.get("commit") == sha]
    if stesso and c["avviato"] and stesso[-1].get("avviato") and stesso[-1]["avviato"] != c["avviato"]:
        c["riavvio"] = True
        gravi.append(f"il backend è ripartito ({stesso[-1]['avviato']} → {c['avviato']}) senza nuova pubblicazione")

    c["gravi"], c["avvisi"] = gravi, avvisi
    with open(storico, "a") as fh:
        fh.write(json.dumps(c, ensure_ascii=False) + "\n")

    tutti = stesso + [c]
    rss_serie = [x["ready"]["rss_mib"] for x in tutti if isinstance(x.get("ready", {}).get("rss_mib"), (int, float))]
    tempi = [x["health"]["s"] for x in tutti if x.get("health", {}).get("stato") == 200]
    with open(riepilogo, "a") as fh:
        fh.write(f"### Monitoraggio di {sha[:8]}: ora {trascorse} di 24\n\n")
        fh.write(f"- campioni: {len(tutti)}; con anomalie gravi: {sum(1 for x in tutti if x.get('gravi'))}; "
                 f"riavvii: {sum(1 for x in tutti if x.get('riavvio'))}\n")
        if rss_serie:
            fh.write(f"- memoria: ultima {rss_serie[-1]} MiB, massima {max(rss_serie)} MiB\n")
        if tempi:
            fh.write(f"- /api/health: mediana {statistics.median(tempi)} s, massimo {max(tempi)} s\n")
        for g in gravi:
            fh.write(f"- **grave**: {g}\n")
        for a in avvisi:
            fh.write(f"- avviso: {a}\n")
    for g in gravi:
        print(f"::error::{g}")
    for a in avvisi:
        print(f"::warning::{a}")
    print(json.dumps(c, ensure_ascii=False))
    return 1 if gravi else 0


if __name__ == "__main__":
    sys.exit(main())
