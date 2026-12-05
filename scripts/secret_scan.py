#!/usr/bin/env python3
"""Controllo automatico delle credenziali scritte nel codice.

Uso:
  python scripts/secret_scan.py                 # tutti i file tracciati da git
  python scripts/secret_scan.py --build DIR     # file prodotti dalla build (es. frontend/build)

Esce con codice 1 se trova qualcosa. Nel rapporto non stampa mai il valore trovato: solo file,
riga, tipo e un'impronta (sha256 abbreviato) da aggiungere a .secret-scan-allow se è un falso
positivo verificato. Le credenziali vanno solo nelle variabili d'ambiente di Render, Cloudflare
e GitHub Actions.
"""
import hashlib
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ALLOW_FILE = ROOT / ".secret-scan-allow"
SKIP_DIRS = {"node_modules", "build", ".git", "__pycache__", "playwright-report", "test-results"}
SKIP_SUFFIX = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".woff", ".woff2", ".ttf", ".mp4", ".zip", ".gz", ".lock", ".map"}
SECRET_NAME = r"[A-Za-z0-9_]*(?:SECRET|API_?KEY|APIKEY|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|ACCESS_KEY)[A-Za-z0-9_]*"

PATTERNS = [
    ("chiave privata", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----")),
    ("chiave AWS", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("token GitHub", re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}")),
    ("token Slack", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}")),
    ("chiave Stripe", re.compile(r"\b(?:sk|rk)_live_[A-Za-z0-9]{16,}")),
    ("chiave Google", re.compile(r"\bAIza[0-9A-Za-z_\-]{35}\b")),
    ("token bot Telegram", re.compile(r"\b\d{8,10}:AA[A-Za-z0-9_\-]{33}\b")),
    ("chiave SendGrid", re.compile(r"\bSG\.[A-Za-z0-9_\-]{22}\.[A-Za-z0-9_\-]{43}\b")),
    ("chiave OpenAI/Anthropic", re.compile(r"\bsk-(?:ant-|proj-)?[A-Za-z0-9_\-]{32,}")),
    ("URL con password", re.compile(r"\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis|amqps?|smtps?)://[^\s:/@'\"$<{]+:(?!<)[^\s@'\"$<{]{3,}@")),
    ("JWT", re.compile(r"\beyJ[A-Za-z0-9_\-]{10,}\.eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}")),
    ("valore usato come nome di variabile", re.compile(r"(?:getenv|environ\.get)\(\s*['\"]([A-Za-z0-9]{24,})['\"]")),
    ("valore di riserva per un segreto", re.compile(r"(?:getenv|environ\.get)\(\s*['\"]" + SECRET_NAME + r"['\"]\s*,\s*['\"]([^'\"]{6,})['\"]")),
    ("valore di riserva per un segreto", re.compile(r"(?:getenv|environ\.get)\(\s*['\"]" + SECRET_NAME + r"['\"]\s*\)\s*or\s*['\"]([^'\"]{6,})['\"]")),
    ("valore di riserva per un segreto", re.compile(r"process\.env\.[A-Z0-9_]*(?:SECRET|KEY|TOKEN|PASSWORD)[A-Z0-9_]*\s*(?:\|\||\?\?)\s*['\"`]([^'\"`]{8,})['\"`]")),
    ("segreto assegnato nel codice", re.compile(r"\b" + SECRET_NAME + r"\s*[:=]\s*['\"]([A-Za-z0-9_\-+/=.]{16,})['\"]")),
    ("chiave API nella query", re.compile(r"(?i)[?&](?:api_?key|apikey|access_token)=([A-Za-z0-9_\-]{16,})")),
    ("chiave esadecimale vicino a tmdb/api", re.compile(r"(?i)(?:tmdb|api_?key|apikey)[^\n]{0,40}?\b([a-f0-9]{32})\b")),
    ("token di 52 caratteri", re.compile(r"(?<![A-Za-z0-9])([A-Z0-9]{52})(?![A-Za-z0-9])")),
]


def fingerprint(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()[:12]


def allowed() -> set:
    if not ALLOW_FILE.exists():
        return set()
    out = set()
    for line in ALLOW_FILE.read_text(encoding="utf-8").splitlines():
        line = line.split("#", 1)[0].strip()
        if line:
            out.add(line)
    return out


def files_tracked():
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout
    return [ROOT / p for p in out.decode().split("\0") if p]


def files_in(directory: Path):
    return [p for p in directory.rglob("*") if p.is_file()]


def scan(paths) -> list:
    allow, found = allowed(), []
    for path in paths:
        rel = path.relative_to(ROOT) if path.is_relative_to(ROOT) else path
        if any(part in SKIP_DIRS for part in rel.parts[:-1]) or path.suffix.lower() in SKIP_SUFFIX:
            continue
        if rel.as_posix() in ("scripts/secret_scan.py", ".secret-scan-allow"):
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for number, line in enumerate(text.splitlines(), 1):
            if len(line) > 5000:
                line = line[:5000]
            for kind, rx in PATTERNS:
                for match in rx.finditer(line):
                    value = match.group(match.lastindex) if match.lastindex else match.group(0)
                    if value.isdigit() or value.isalpha() and kind == "token di 52 caratteri":
                        continue
                    fp = fingerprint(value)
                    if fp in allow:
                        continue
                    found.append((rel.as_posix(), number, kind, fp))
    return found


def main(argv) -> int:
    if len(argv) >= 2 and argv[0] == "--build":
        paths = files_in(Path(argv[1]).resolve())
        where = "build"
    else:
        paths, where = files_tracked(), "repository"
    found = scan(paths)
    if not found:
        print(f"Controllo credenziali ({where}): nessuna credenziale trovata in {len(paths)} file.")
        return 0
    print(f"Controllo credenziali ({where}): {len(found)} possibili credenziali (valori non mostrati).")
    for rel, number, kind, fp in found:
        print(f"  {rel}:{number}  {kind}  impronta {fp}")
    print("Sposta il valore in una variabile d'ambiente. Se è un falso positivo verificato, aggiungi "
          "l'impronta a .secret-scan-allow con un commento.")
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
