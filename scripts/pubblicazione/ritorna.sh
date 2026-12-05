#!/usr/bin/env bash
# Ripristina su `produzione` il contenuto di una versione già pubblicata (cercata tra le righe «Origine:»),
# con un nuovo commit. Uso: ritorna.sh VERSIONE [--prova] [remote]  — stampa il nuovo commit.
set -euo pipefail
versione=$1; prova=${2:-}; remote=${3:-origin}
[[ "$versione" =~ ^[0-9a-f]{7,40}$ ]] || { echo "Versione non valida" >&2; exit 1; }
git fetch -q "$remote" produzione
head=$(git rev-parse "$remote/produzione")
target=""
for c in $(git log --first-parent --format=%H --grep '^Origine: ' "$head"); do
  origin=$(git log -1 --format=%B "$c" | sed -n 's/^Origine: [^@]*@\([0-9a-f]*\)$/\1/p')
  if [ -n "$origin" ] && [ "${origin#"$versione"}" != "$origin" ]; then target=$c; break; fi
done
[ -n "$target" ] || { echo "$versione non risulta pubblicata su produzione" >&2; exit 1; }
tree=$(git rev-parse "$target^{tree}")
if [ "$(git rev-parse "$head^{tree}")" = "$tree" ]; then echo "produzione ha già questo contenuto" >&2; echo "$head"; exit 0; fi
msg=$(printf 'Ritorno alla versione %s\n\nContenuto di: %s\nAvviato da: %s (run %s)' "$versione" "$target" "${GITHUB_ACTOR:-locale}" "${GITHUB_RUN_ID:-locale}")
new=$(git commit-tree "$tree" -p "$head" -m "$msg")
git diff --stat "$head" "$new" | tail -1 >&2
if [ "$prova" = "--prova" ]; then echo "Prova: nessun push" >&2; else git push -q "$remote" "$new:refs/heads/produzione"; fi
echo "$new"
