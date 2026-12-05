"""Rifiuta la pubblicazione se il ramo di destinazione e l'ambiente GitHub non sono protetti davvero.

Controlli (API in sola lettura, token del workflow):
- ruleset attivo sul ramo con le regole deletion, non_fast_forward e update;
- ambiente con revisore obbligatorio (l'utente indicato) e rami di avvio limitati.
Uso: controlla_protezioni.py --ramo produzione --ambiente produzione --revisore andrew14420100
     [--solo-ramo] [--solo-ambiente]
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request

API = "https://api.github.com"
REGOLE = {"deletion", "non_fast_forward", "update"}


def get(path):
    req = urllib.request.Request(API + path, headers={
        "Accept": "application/vnd.github+json",
        "Authorization": f"Bearer {os.environ['GH_TOKEN']}",
        "X-GitHub-Api-Version": "2022-11-28",
    })
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, None


def controlla_ramo(repo, ramo):
    stato, regole = get(f"/repos/{repo}/rules/branches/{ramo}")
    if stato != 200:
        return [f"regole del ramo {ramo} non leggibili (HTTP {stato})"]
    presenti = {r.get("type") for r in regole or []}
    mancanti = sorted(REGOLE - presenti)
    if mancanti:
        return [f"ramo {ramo}: mancano le regole {', '.join(mancanti)} (presenti: {', '.join(sorted(presenti)) or 'nessuna'})"]
    print(f"ramo {ramo}: regole attive {', '.join(sorted(presenti))}")
    return []


def controlla_ambiente(repo, ambiente, revisore):
    stato, env = get(f"/repos/{repo}/environments/{ambiente}")
    if stato != 200:
        return [f"ambiente {ambiente} assente o non leggibile (HTTP {stato})"]
    errori = []
    revisori = [
        rv.get("reviewer", {}).get("login", "")
        for regola in env.get("protection_rules", []) if regola.get("type") == "required_reviewers"
        for rv in regola.get("reviewers", [])
    ]
    if revisore.lower() not in [r.lower() for r in revisori]:
        errori.append(f"ambiente {ambiente}: {revisore} non è revisore obbligatorio (revisori: {revisori or 'nessuno'})")
    if not env.get("deployment_branch_policy"):
        errori.append(f"ambiente {ambiente}: qualunque ramo può avviarlo, limita ai rami di pubblicazione")
    if not errori:
        print(f"ambiente {ambiente}: revisore obbligatorio {revisore}, rami limitati")
    return errori


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--ramo", default="produzione")
    p.add_argument("--ambiente", default="produzione")
    p.add_argument("--revisore", default="andrew14420100")
    p.add_argument("--solo-ramo", action="store_true")
    p.add_argument("--solo-ambiente", action="store_true")
    a = p.parse_args()
    repo = os.environ["REPO"]
    errori = []
    if not a.solo_ambiente:
        errori += controlla_ramo(repo, a.ramo)
    if not a.solo_ramo:
        errori += controlla_ambiente(repo, a.ambiente, a.revisore)
    for e in errori:
        print(f"::error::{e}")
    sys.exit(1 if errori else 0)


if __name__ == "__main__":
    main()
