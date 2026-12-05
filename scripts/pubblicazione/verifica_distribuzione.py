"""Prova che Cloudflare Pages e Render servano davvero il commit atteso (anche per versioni senza identificativo).

Ambiente: ATTESO (commit completo), REPO (owner/nome), GH_TOKEN, SITE, BACKEND.
Pages: controllo «Cloudflare Pages» riuscito sul commit → URL della distribuzione → stessi file JS/CSS con impronta
serviti da SITE. Render: distribuzione GitHub di render[bot] per il commit con stato «success», la più recente
tra quelle di Render; il backend risponde; se /api/health dichiara il commit, deve coincidere.
Uso: python3 verifica_distribuzione.py [--minuti 40] [--solo-pages] [--solo-render] [--esito file.json]
Con --esito scrive le prove raccolte (URL della build, file con impronta, distribuzione Render, ora): il
monitoraggio delle 24 ore parte da lì.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timezone

ASSET = re.compile(r'/static/(?:js|css)/[\w.-]+\.(?:js|css)')
PREVIEW = re.compile(r"https://[0-9a-f]{8}\.[a-z0-9-]+\.pages\.dev")
dettagli = {}


def gh(path):
    out = subprocess.run(["gh", "api", path], capture_output=True, text=True)
    if out.returncode:
        raise RuntimeError(out.stderr.strip()[:200])
    return json.loads(out.stdout)


def fetch(url, timeout=20):
    req = urllib.request.Request(url, headers={"Cache-Control": "no-cache", "User-Agent": "dg-verifica"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read().decode("utf-8", "replace")


def assets(html):
    return sorted(set(ASSET.findall(html)))


def pages_ok(repo, sha, site):
    runs = gh(f"repos/{repo}/commits/{sha}/check-runs?check_name=Cloudflare%20Pages")["check_runs"]
    if not runs:
        return False, "controllo Cloudflare Pages non ancora presente"
    run = max(runs, key=lambda r: r.get("started_at") or "")
    if run["status"] != "completed":
        return False, "build di Pages in corso"
    if run["conclusion"] != "success":
        raise SystemExit(f"build di Pages non riuscita: {run['conclusion']}")
    urls = PREVIEW.findall(run["output"].get("summary") or "")
    if not urls:
        return False, "URL della distribuzione non ancora indicato"
    _, built = fetch(urls[0] + "/")
    _, served = fetch(f"{site}/?verifica={int(time.time())}")
    a, b = assets(built), assets(served)
    if not a:
        raise SystemExit("la distribuzione di Pages non contiene file con impronta")
    if a != b:
        return False, f"il sito serve ancora un'altra build ({len(set(a) - set(b))} file diversi)"
    m = re.search(r'name="dg-commit" content="([0-9a-f]*)"', served)
    if m and m.group(1) and not sha.startswith(m.group(1)) and m.group(1) != sha:
        raise SystemExit(f"il sito dichiara il commit {m.group(1)[:8]}")
    dettagli.update(pages_url=urls[0], pages_file=a)
    return True, f"Pages: {urls[0]} servita da {site} ({len(a)} file identici)"


def render_ok(repo, sha, backend):
    deps = gh(f"repos/{repo}/deployments?per_page=30")
    mine = [d for d in deps if d.get("creator", {}).get("login") == "render[bot]"]
    target = [d for d in mine if d["sha"] == sha]
    if not target:
        return False, "nessuna distribuzione Render per questo commit"
    d = max(target, key=lambda x: x["created_at"])
    newer = [x for x in mine if x["created_at"] > d["created_at"] and x["sha"] != sha]
    if newer:
        raise SystemExit(f"Render ha una distribuzione più recente di un altro commit: {newer[0]['sha'][:8]}")
    statuses = gh(f"repos/{repo}/deployments/{d['id']}/statuses")
    state = statuses[0]["state"] if statuses else "pending"
    if state in ("failure", "error"):
        raise SystemExit(f"distribuzione Render fallita ({state})")
    if state != "success":
        return False, f"distribuzione Render: {state}"
    code, body = fetch(f"{backend}/api/health")
    if code != 200:
        return False, f"backend non pronto ({code})"
    salute = json.loads(body)
    declared = salute.get("commit")
    if declared and declared != sha:
        return False, f"il backend dichiara ancora {declared[:8]}"
    dettagli.update(render_distribuzione=d["id"], render_creata=d["created_at"], backend_avviato=salute.get("avviato"))
    return True, f"Render: distribuzione {d['id']} riuscita ({d['environment']})" + (", commit dichiarato" if declared else "")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--minuti", type=int, default=40)
    ap.add_argument("--solo-pages", action="store_true")
    ap.add_argument("--solo-render", action="store_true")
    ap.add_argument("--esito")
    args = ap.parse_args()
    sha, repo = os.environ["ATTESO"], os.environ["REPO"]
    site, backend = os.environ.get("SITE", "https://doveguardarlo.eu"), os.environ.get("BACKEND", "https://flixit-backend.onrender.com")
    todo = {"pages": not args.solo_render, "render": not args.solo_pages}
    deadline = time.time() + args.minuti * 60
    while True:
        for name, check in (("pages", lambda: pages_ok(repo, sha, site)), ("render", lambda: render_ok(repo, sha, backend))):
            if todo.get(name):
                try:
                    ok, msg = check()
                except (RuntimeError, OSError, ValueError) as exc:
                    ok, msg = False, f"{name}: {exc.__class__.__name__}"
                print(("OK   " if ok else "...  ") + msg, flush=True)
                if ok:
                    todo[name] = False
                    with open(os.environ.get("GITHUB_STEP_SUMMARY", os.devnull), "a") as fh:
                        fh.write(f"- {msg}\n")
        if not any(todo.values()):
            if args.esito:
                dettagli.update(commit=sha, verificato_alle=datetime.now(timezone.utc).isoformat(timespec="seconds"))
                with open(args.esito, "w") as fh:
                    json.dump(dettagli, fh, indent=1)
            return
        if time.time() > deadline:
            sys.exit(f"tempo scaduto: non verificati {[k for k, v in todo.items() if v]}")
        time.sleep(20)


if __name__ == "__main__":
    main()
