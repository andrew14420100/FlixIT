"""Monitoraggio delle prime 24 ore dopo una pubblicazione: un campione per esecuzione, in sola lettura.

Quando parte: dal file monitoraggio/<commit>.inizio.json, scritto da «Verifica della pubblicazione» SOLO dopo che
Cloudflare Pages e Render servono entrambi il commit in testa a `produzione`. Senza quel file non campiona; se il
file manca 90 minuti dopo il commit, la pubblicazione non è stata verificata ed è un'anomalia grave.

Ogni campione: disponibilità del backend (fino a 3 tentativi), memoria (rss_mib), avvio del processo, distribuzione
Render corrente, file serviti dal sito rispetto alla build verificata, controlli di fumo.

Riavvii, classificati confrontando l'istante di avvio del processo con il campione precedente:
- nuova distribuzione: Render ha una distribuzione diversa da quella verificata → grave (fuori dal workflow);
- avvio a freddo: il processo è nato durante la nostra richiesta, che è stata lenta (il piano gratuito spegne il
  servizio dopo inattività) → avviso;
- probabile crash per memoria: riavvio non spiegato dopo un campione con memoria alta → grave;
- riavvio non spiegato (crash o riavvio della piattaforma) → grave; i dettagli sono negli eventi di Render.
Indisponibilità: risposta al 2° o 3° tentativo = temporanea (avviso; grave se ripetuta nel campione successivo);
nessuna risposta in 3 tentativi = indisponibile (grave).

Ambiente: GH_TOKEN, REPO, SITE, BACKEND, DATI (cartella con monitoraggio/), GITHUB_STEP_SUMMARY.
Uscita 1 con anomalie gravi (GitHub avvisa per e-mail), 0 altrimenti.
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
ATTESA_VERIFICA = timedelta(minutes=90)
RSS_ATTENZIONE, RSS_GRAVE = 380, 460          # MiB; il piano gratuito ha 512 MiB
LENTO_S = 8.0
AVVIO_A_FREDDO_S = 10.0
TENTATIVI = 3
PAUSA_S = float(os.environ.get("PAUSA_TENTATIVI", "20"))
ASSET = re.compile(r'/static/(?:js|css)/[\w.-]+\.(?:js|css)')
FUMO = [  # attraverso il sito (proxy Cloudflare → Render), come un visitatore
    "/api/public/home-bootstrap-fast",
    "/api/tmdb/genre/movie/list",
    "/api/public/seo/movie/603",
    "/api/public/sitemap.xml",
]


def gh(path):
    out = subprocess.run(["gh", "api", path], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def quando(testo):
    return datetime.fromisoformat(testo.replace("Z", "+00:00")) if testo else None


def chiama(url, timeout=30):
    inizio_ora = datetime.now(timezone.utc)
    inizio = time.monotonic()
    req = urllib.request.Request(url, headers={"User-Agent": "dg-monitoraggio", "Cache-Control": "no-cache"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, round(time.monotonic() - inizio, 2), r.read().decode("utf-8", "replace"), inizio_ora
    except urllib.error.HTTPError as e:
        return e.code, round(time.monotonic() - inizio, 2), "", inizio_ora
    except OSError as e:
        return 0, round(time.monotonic() - inizio, 2), e.__class__.__name__, inizio_ora


def ultima_distribuzione_render(repo):
    deps = gh(f"repos/{repo}/deployments?per_page=20")
    mine = [d for d in deps if d.get("creator", {}).get("login") == "render[bot]"]
    return max(mine, key=lambda d: d["created_at"]) if mine else None


def classifica_riavvio(precedente, attuale, inizio_richiesta, durata, distribuzione_cambiata):
    if distribuzione_cambiata:
        return "nuova distribuzione"
    avvio = quando(attuale)
    if avvio and durata >= AVVIO_A_FREDDO_S and \
            inizio_richiesta - timedelta(seconds=5) <= avvio <= inizio_richiesta + timedelta(seconds=durata + 5):
        return "avvio a freddo"
    rss = (precedente or {}).get("ready", {}).get("rss_mib")
    if isinstance(rss, (int, float)) and rss >= RSS_ATTENZIONE:
        return "probabile crash per memoria"
    return "riavvio non spiegato"


def main():
    repo = os.environ["REPO"]
    site = os.environ.get("SITE", "https://doveguardarlo.eu")
    backend = os.environ.get("BACKEND", "https://flixit-backend.onrender.com")
    cartella = os.path.join(os.environ.get("DATI", "."), "monitoraggio")
    riepilogo = os.environ.get("GITHUB_STEP_SUMMARY", os.devnull)
    os.makedirs(cartella, exist_ok=True)

    testa = gh(f"repos/{repo}/commits/produzione")
    sha = testa["sha"]
    ora = datetime.now(timezone.utc)
    pubblicato = quando(testa["commit"]["committer"]["date"])
    file_inizio = os.path.join(cartella, f"{sha}.inizio.json")
    if not os.path.exists(file_inizio):
        if ora - pubblicato > FINESTRA + ATTESA_VERIFICA:
            print(f"fuori finestra: {sha[:8]} pubblicato il {pubblicato:%d/%m %H:%M} UTC, nessun monitoraggio in corso")
            return 0
        if ora - pubblicato > ATTESA_VERIFICA:
            print(f"::error::{sha[:8]} è su produzione da {int((ora - pubblicato).total_seconds() // 60)} minuti "
                  "ma la verifica della pubblicazione non è riuscita: monitoraggio non avviato")
            return 1
        print(f"in attesa: {sha[:8]} non ancora verificato su Pages e Render, il monitoraggio non è partito")
        return 0
    with open(file_inizio) as fh:
        inizio = json.load(fh)
    partenza = quando(inizio["verificato_alle"])
    if ora - partenza > FINESTRA + timedelta(minutes=45):
        print(f"monitoraggio di {sha[:8]} concluso (iniziato {partenza:%d/%m %H:%M} UTC)")
        return 0
    ore = round((ora - partenza).total_seconds() / 3600, 2)

    storico = os.path.join(cartella, f"{sha}.jsonl")
    precedenti = []
    if os.path.exists(storico):
        with open(storico) as fh:
            precedenti = [json.loads(r) for r in fh if r.strip()]
    prec = precedenti[-1] if precedenti else None
    gravi, avvisi = [], []
    c = {"ora": ora.isoformat(timespec="seconds"), "commit": sha, "ore": ore}

    # Disponibilità del backend
    tentativi, salute = [], {}
    for n in range(TENTATIVI):
        code, t, corpo, partita = chiama(f"{backend}/api/health")
        tentativi.append({"stato": code, "s": t, "inizio": partita.isoformat(timespec="seconds")})
        if code == 200:
            try:
                salute = json.loads(corpo)
            except ValueError:
                pass
            break
        if n < TENTATIVI - 1:
            time.sleep(PAUSA_S)
    c["health"] = tentativi
    riuscita = tentativi[-1]["stato"] == 200
    ripetuta = bool(prec and prec.get("disponibilita") in ("temporanea", "indisponibile"))
    if not riuscita:
        c["disponibilita"] = "indisponibile"
        gravi.append(f"backend indisponibile: {[x['stato'] for x in tentativi]} in {TENTATIVI} tentativi")
    elif len(tentativi) > 1:
        c["disponibilita"] = "temporanea"
        msg = f"indisponibilità temporanea: risposta al tentativo {len(tentativi)} ({[x['stato'] for x in tentativi]})"
        (gravi if ripetuta else avvisi).append(msg + (" — ripetuta" if ripetuta else ""))
    else:
        c["disponibilita"] = "disponibile"
    c["avviato"] = salute.get("avviato")
    if salute.get("commit") and salute["commit"] != sha:
        gravi.append(f"il backend serve {salute['commit'][:8]}, produzione è {sha[:8]}")

    # Distribuzione Render
    dist = ultima_distribuzione_render(repo)
    c["render"] = {"id": dist and dist["id"], "sha": dist and dist["sha"]}
    cambiata = bool(dist and dist["id"] != inizio.get("render_distribuzione"))
    if cambiata:
        gravi.append(f"Render ha una nuova distribuzione ({dist['sha'][:8]}, id {dist['id']}) diversa da quella verificata: "
                     "pubblicazione fuori dal workflow o ripubblicazione manuale")

    # Riavvii
    # Ultimo avvio noto: un campione senza risposta non ha «avviato» e non deve cancellare il riferimento.
    noti = [x for x in precedenti if x.get("avviato")]
    riferimento = noti[-1]["avviato"] if noti else inizio.get("backend_avviato")
    prec_noto = noti[-1] if noti else None
    if riuscita and c["avviato"] and riferimento and c["avviato"] != riferimento:
        ultimo = tentativi[-1]
        tipo = classifica_riavvio(prec_noto, c["avviato"], quando(ultimo["inizio"]), ultimo["s"], cambiata)
        c["riavvio"] = tipo
        msg = f"{tipo}: processo avviato alle {c['avviato']} (prima {riferimento})"
        (avvisi if tipo == "avvio a freddo" else gravi).append(msg)

    # Memoria e stato
    code, t, corpo, _ = chiama(f"{backend}/api/health/ready")
    pronto = {}
    if code == 200:
        try:
            pronto = json.loads(corpo)
        except ValueError:
            pass
    rss = pronto.get("rss_mib")
    c["ready"] = {"stato": code, "s": t, "esito": pronto.get("status"), "rss_mib": rss, "controlli": pronto.get("checks")}
    if riuscita and code != 200:
        gravi.append(f"/api/health/ready risponde {code}")
    elif pronto and pronto.get("status") != "ready":
        avvisi.append(f"ready: {pronto.get('status')} {pronto.get('checks')}")
    if isinstance(rss, (int, float)):
        if rss >= RSS_GRAVE:
            gravi.append(f"memoria {rss} MiB (soglia grave {RSS_GRAVE})")
        elif rss >= RSS_ATTENZIONE:
            avvisi.append(f"memoria {rss} MiB (soglia di attenzione {RSS_ATTENZIONE})")

    # Sito: stessa build verificata
    code, t, corpo, _ = chiama(f"{site}/?monitoraggio={int(time.time())}")
    c["sito"] = {"stato": code, "s": t}
    if code != 200:
        gravi.append(f"il sito risponde {code or 'nessuna risposta'}")
    elif inizio.get("pages_file") and sorted(set(ASSET.findall(corpo))) != inizio["pages_file"]:
        gravi.append("il sito serve file diversi dalla build verificata")

    # Controlli di fumo
    c["fumo"] = {}
    for percorso in FUMO:
        code, t, _, _ = chiama(site + percorso)
        c["fumo"][percorso] = {"stato": code, "s": t}
        if code >= 500 or code == 0:
            gravi.append(f"{percorso}: {code or 'nessuna risposta'}")
        elif code != 200:
            avvisi.append(f"{percorso}: {code}")
        elif t > LENTO_S:
            avvisi.append(f"{percorso}: {t} s")

    c["gravi"], c["avvisi"] = gravi, avvisi
    with open(storico, "a") as fh:
        fh.write(json.dumps(c, ensure_ascii=False) + "\n")

    tutti = precedenti + [c]
    rss_serie = [x["ready"]["rss_mib"] for x in tutti if isinstance(x.get("ready", {}).get("rss_mib"), (int, float))]
    tempi = [x["health"][-1]["s"] for x in tutti if x.get("health") and x["health"][-1]["stato"] == 200]
    nomi = {"temporanea": "indisponibilità temporanea", "indisponibile": "indisponibile"}
    conta = {}
    for x in tutti:
        for chiave in (x.get("riavvio"), nomi.get(x.get("disponibilita"))):
            if chiave:
                conta[chiave] = conta.get(chiave, 0) + 1
    with open(riepilogo, "a") as fh:
        fh.write(f"### Monitoraggio di {sha[:8]}: ora {ore} di 24 (dalla verifica delle {partenza:%d/%m %H:%M} UTC)\n\n")
        fh.write(f"- campioni: {len(tutti)}; con anomalie gravi: {sum(1 for x in tutti if x.get('gravi'))}\n")
        fh.write(f"- eventi: {', '.join(f'{k} {v}' for k, v in sorted(conta.items())) or 'nessuno'}\n")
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
