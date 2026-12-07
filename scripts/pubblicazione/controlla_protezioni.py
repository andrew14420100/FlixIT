"""Controlla che le pubblicazioni non possano avvenire senza l'approvazione del proprietario.

Tre gruppi di controlli; ognuno fallisce in modo esplicito (::error::) e il riepilogo dice che cosa NON è
verificabile con il token del workflow, così non viene scambiato per verificato.

1. Rami protetti (produzione, prova-pubblicazione) — API dei rulesets:
   - regole attive sul ramo: deletion, non_fast_forward, update;
   - ogni ruleset che le fornisce è «active», di tipo branch, definito nel repository;
   - il token del workflow non può aggirarli (current_user_can_bypass = never);
   - se l'elenco dei bypass è visibile: le regole di integrità (deletion, non_fast_forward) vengono da rulesets
     SENZA bypass; «update» da rulesets il cui unico bypass è DeployKey in modalità always (mai «exempt»).
2. Ambiente di pubblicazione (produzione):
   - revisori obbligatori: esattamente il proprietario; «prevent self-review» spento (unico revisore);
   - amministratori senza bypass (can_admins_bypass = false);
   - rami ammessi: esattamente integrazione-webtorrent e main, nomi senza caratteri jolly;
   - nessun altro ambiente con nome di collaudo (la chiave deve esistere in un solo ambiente).
3. Workflow (sui rami che possono usare l'ambiente e su quello corrente): solo pubblica-produzione.yml e
   ritorna-versione.yml citano l'ambiente produzione, la chiave o «ssh-key:»; nessuno usa pull_request_target.

Uso: controlla_protezioni.py [--solo-rami] [--solo-ambiente] [--solo-workflow] [--rami produzione prova-pubblicazione]
Ambiente: GH_TOKEN, REPO (per i gruppi 1 e 2). Il gruppo 3 usa git sul checkout corrente.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.github.com"
PROPRIETARIO = "andrew14420100"
AMBIENTE = "produzione"
RAMI_AMMESSI = {"integrazione-webtorrent", "main"}
INTEGRITA = {"deletion", "non_fast_forward"}
AGGIORNAMENTO = "update"
WORKFLOW_AMMESSI = {"pubblica-produzione.yml", "ritorna-versione.yml"}
# Il collaudo cita l'ambiente (per provare che da un ramo non ammesso viene rifiutato) e il nome del segreto (per
# provare che senza ambiente è vuoto); non usa mai ssh-key, quindi non può spingere con la chiave.
WORKFLOW_SOLO_AMBIENTE = {"prova-protezioni.yml"}
SEGRETO = "PUBBLICAZIONE_DEPLOY_KEY"

errori, limiti, esiti = [], [], []


def errore(msg):
    errori.append(msg)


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


# --- 1. Rami -------------------------------------------------------------------------------------------

def ruleset_copre(conditions, ramo):
    ref = (conditions or {}).get("ref_name", {})
    nome = f"refs/heads/{ramo}"
    incluso = any(p in (nome, "~ALL") or (p.endswith("*") and nome.startswith(p[:-1])) for p in ref.get("include", []))
    escluso = any(p == nome or (p.endswith("*") and nome.startswith(p[:-1])) for p in ref.get("exclude", []))
    return incluso and not escluso


def controlla_ramo(repo, ramo):
    stato, regole = get(f"/repos/{repo}/rules/branches/{urllib.parse.quote(ramo)}")
    if stato != 200:
        return errore(f"ramo {ramo}: regole non leggibili (HTTP {stato})")
    per_tipo = {}
    for r in regole or []:
        per_tipo.setdefault(r.get("type"), set()).add(r.get("ruleset_id"))
    mancanti = sorted((INTEGRITA | {AGGIORNAMENTO}) - set(per_tipo))
    if mancanti:
        return errore(f"ramo {ramo}: mancano le regole {', '.join(mancanti)} (attive: {', '.join(sorted(per_tipo)) or 'nessuna'})")

    visibili = True
    for rid in sorted({i for ids in per_tipo.values() for i in ids if i}):
        stato, rs = get(f"/repos/{repo}/rulesets/{rid}")
        if stato != 200:
            errore(f"ruleset {rid}: non leggibile (HTTP {stato})")
            continue
        nome = rs.get("name", rid)
        tipi = {r.get("type") for r in rs.get("rules", [])}
        if rs.get("enforcement") != "active":
            errore(f"ruleset «{nome}»: stato {rs.get('enforcement')}, deve essere active")
        if rs.get("target") != "branch" or rs.get("source_type") != "Repository":
            errore(f"ruleset «{nome}»: tipo {rs.get('target')}/{rs.get('source_type')}, atteso branch/Repository")
        if not ruleset_copre(rs.get("conditions"), ramo):
            errore(f"ruleset «{nome}»: le condizioni non coprono {ramo}")
        if rs.get("current_user_can_bypass", "never") != "never":
            errore(f"ruleset «{nome}»: il token del workflow può aggirarlo ({rs.get('current_user_can_bypass')})")
        if "bypass_actors" not in rs:
            visibili = False
            continue
        bypass = rs["bypass_actors"] or []
        if any(b.get("bypass_mode") == "exempt" for b in bypass):
            errore(f"ruleset «{nome}»: bypass «exempt» (nessuna traccia nel registro): non ammesso")
        if tipi & INTEGRITA:
            if bypass:
                errore(f"ruleset «{nome}»: contiene {', '.join(sorted(tipi & INTEGRITA))} ma ha eccezioni "
                       f"({[b.get('actor_type') for b in bypass]}); force push e cancellazione devono valere per tutti")
        if AGGIORNAMENTO in tipi:
            ammesso = [{"actor_type": "DeployKey", "bypass_mode": "always"}]
            reali = [{"actor_type": b.get("actor_type"), "bypass_mode": b.get("bypass_mode", "always")} for b in bypass]
            if reali != ammesso:
                errore(f"ruleset «{nome}»: eccezioni a «update» {reali}; ammessa solo DeployKey/always")
        if tipi & INTEGRITA and AGGIORNAMENTO in tipi:
            errore(f"ruleset «{nome}»: integrità e «update» nello stesso ruleset: l'eccezione per la chiave "
                   "permetterebbe anche force push e cancellazione")
    if not visibili:
        limiti.append(f"ramo {ramo}: l'elenco delle eccezioni dei rulesets non è visibile al token del workflow; "
                      "lo prova il collaudo pratico (token rifiutato; chiave: force push e cancellazione rifiutati)")
    esiti.append(f"ramo {ramo}: {', '.join(sorted(per_tipo))} da rulesets attivi; token del workflow senza bypass")


# --- 2. Ambiente ---------------------------------------------------------------------------------------

def controlla_ambiente(repo):
    stato, env = get(f"/repos/{repo}/environments/{AMBIENTE}")
    if stato != 200:
        return errore(f"ambiente {AMBIENTE}: assente o non leggibile (HTTP {stato})")
    regole = env.get("protection_rules", [])
    revisione = [r for r in regole if r.get("type") == "required_reviewers"]
    if not revisione:
        errore(f"ambiente {AMBIENTE}: nessun revisore obbligatorio")
    for r in revisione:
        revisori = {(x.get("type"), (x.get("reviewer") or {}).get("login", "").lower()) for x in r.get("reviewers", [])}
        if revisori != {("User", PROPRIETARIO.lower())}:
            errore(f"ambiente {AMBIENTE}: revisori {sorted(revisori)}, ammesso solo {PROPRIETARIO}")
        if r.get("prevent_self_review"):
            errore(f"ambiente {AMBIENTE}: «Prevent self-review» attivo: con un solo revisore nessuno potrebbe approvare")
    if "can_admins_bypass" not in env:
        errore(f"ambiente {AMBIENTE}: campo can_admins_bypass assente nella risposta: impossibile escludere il bypass degli amministratori")
    elif env["can_admins_bypass"]:
        errore(f"ambiente {AMBIENTE}: gli amministratori possono saltare l'approvazione "
               "(disattiva «Allow administrators to bypass configured protection rules»)")
    altre = [r.get("type") for r in regole if r.get("type") not in ("required_reviewers", "branch_policy", "wait_timer")]
    if altre:
        limiti.append(f"ambiente {AMBIENTE}: regole aggiuntive {altre} (non valutate)")

    politica = env.get("deployment_branch_policy") or {}
    if politica.get("protected_branches") or not politica.get("custom_branch_policies"):
        errore(f"ambiente {AMBIENTE}: i rami ammessi devono essere un elenco esplicito ({politica or 'qualunque ramo'})")
    else:
        stato, pol = get(f"/repos/{repo}/environments/{AMBIENTE}/deployment-branch-policies?per_page=100")
        if stato != 200:
            errore(f"ambiente {AMBIENTE}: rami ammessi non leggibili (HTTP {stato})")
        else:
            voci = [(p.get("type", "branch"), p.get("name", "")) for p in pol.get("branch_policies", [])]
            nomi = {n for t, n in voci if t == "branch"}
            if any(t != "branch" for t, _ in voci):
                errore(f"ambiente {AMBIENTE}: ammessi anche tag {[n for t, n in voci if t != 'branch']}")
            if any(re.search(r"[*?\[\]]", n) for n in nomi):
                errore(f"ambiente {AMBIENTE}: rami con caratteri jolly {sorted(nomi)}")
            if nomi != RAMI_AMMESSI:
                errore(f"ambiente {AMBIENTE}: rami ammessi {sorted(nomi)}, attesi {sorted(RAMI_AMMESSI)}")

    stato, tutti = get(f"/repos/{repo}/environments?per_page=100")
    if stato == 200:
        nomi = sorted(e.get("name", "") for e in tutti.get("environments", []))
        sospetti = [n for n in nomi if re.search(r"collaudo|prova|test|staging", n, re.I)]
        if sospetti:
            errore(f"ambienti di collaudo presenti {sospetti}: la chiave di pubblicazione deve stare solo in «{AMBIENTE}»")
        esiti.append(f"ambienti nel repository: {', '.join(nomi)}")
    limiti.append("chiavi di deploy e segreti per ambiente non sono leggibili dal token del workflow: "
                  "una sola chiave con scrittura e segreto solo in «produzione» si controllano nel pannello "
                  "(procedura guidata) e, per il segreto, dal job senza ambiente del collaudo")
    esiti.append(f"ambiente {AMBIENTE}: controlli eseguiti")


# --- 3. Workflow ---------------------------------------------------------------------------------------

def file_workflow(ref):
    if ref is None:
        base = ".github/workflows"
        if not os.path.isdir(base):
            return {}
        return {f: open(os.path.join(base, f), encoding="utf-8").read()
                for f in os.listdir(base) if f.endswith((".yml", ".yaml"))}
    out = subprocess.run(["git", "ls-tree", "--name-only", f"{ref}:.github/workflows"], capture_output=True, text=True)
    if out.returncode:
        return None
    return {f: subprocess.run(["git", "show", f"{ref}:.github/workflows/{f}"], capture_output=True, text=True).stdout
            for f in out.stdout.split() if f.endswith((".yml", ".yaml"))}


USA_AMBIENTE = re.compile(r"environment:\s*(?:\n\s+name:\s*)?['\"]?produzione['\"]?\s*$", re.M | re.I)


def controlla_workflow():
    rami = [("ramo corrente", None)] + [(r, f"origin/{r}") for r in sorted(RAMI_AMMESSI)]
    for etichetta, ref in rami:
        files = file_workflow(ref)
        if files is None:
            limiti.append(f"workflow di {etichetta}: ramo non scaricato, non controllato")
            continue
        for nome, testo in sorted(files.items()):
            senza_commenti = "\n".join(l for l in testo.splitlines() if not l.lstrip().startswith("#"))
            citazioni = []
            if USA_AMBIENTE.search(senza_commenti):
                citazioni.append("ambiente produzione")
            if SEGRETO in senza_commenti:
                citazioni.append(SEGRETO)
            if re.search(r"^\s*ssh-key:", senza_commenti, re.M):
                citazioni.append("ssh-key")
            ammesse = (["ambiente produzione", SEGRETO, "ssh-key"] if nome in WORKFLOW_AMMESSI
                       else ["ambiente produzione", SEGRETO] if nome in WORKFLOW_SOLO_AMBIENTE else [])
            vietate = [c for c in citazioni if c not in ammesse]
            if vietate:
                errore(f"workflow {nome} ({etichetta}) usa {', '.join(vietate)}: ammesso solo in {sorted(WORKFLOW_AMMESSI)}")
            if re.search(r"\bpull_request_target\b", senza_commenti):
                errore(f"workflow {nome} ({etichetta}) usa pull_request_target")
        esiti.append(f"workflow di {etichetta}: {len(files)} file controllati")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--rami", nargs="+", default=["produzione", "prova-pubblicazione"])
    ap.add_argument("--solo-rami", action="store_true")
    ap.add_argument("--solo-ambiente", action="store_true")
    ap.add_argument("--solo-workflow", action="store_true")
    a = ap.parse_args()
    tutti = not (a.solo_rami or a.solo_ambiente or a.solo_workflow)
    repo = os.environ.get("REPO", "")
    if tutti or a.solo_rami:
        for ramo in a.rami:
            controlla_ramo(repo, ramo)
    if tutti or a.solo_ambiente:
        controlla_ambiente(repo)
    if tutti or a.solo_workflow:
        controlla_workflow()

    riepilogo = os.environ.get("GITHUB_STEP_SUMMARY", os.devnull)
    with open(riepilogo, "a", encoding="utf-8") as fh:
        fh.write("### Protezioni della pubblicazione\n\n")
        for e in esiti:
            fh.write(f"- {e}\n")
        for e in errori:
            fh.write(f"- **errore**: {e}\n")
        for e in limiti:
            fh.write(f"- non verificabile qui: {e}\n")
    for e in esiti:
        print(f"ok: {e}")
    for e in limiti:
        print(f"::notice::{e}")
    for e in errori:
        print(f"::error::{e}")
    return 1 if errori else 0


if __name__ == "__main__":
    sys.exit(main())
