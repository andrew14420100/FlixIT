#!/usr/bin/env bash
# Ripristina sul ramo di pubblicazione il contenuto di una versione già pubblicata (cercata tra le righe
# «Origine:»), con un nuovo commit. Uso: ritorna.sh VERSIONE [--prova] [remote] — stampa il nuovo commit.
# Con --prova calcola e controlla il commit ma non lo spinge. RAMO come in promuovi.sh.
set -euo pipefail
versione=$1; prova=${2:-}; remote=${3:-origin}
ramo=${RAMO:-produzione}
[[ "$versione" =~ ^[0-9a-f]{7,40}$ ]] || { echo "Versione non valida" >&2; exit 1; }
[[ "$prova" =~ ^(--prova)?$ ]] || { echo "Opzione non valida" >&2; exit 1; }
[[ "$ramo" =~ ^(produzione|prova-pubblicazione)$ ]] || { echo "Ramo di destinazione non ammesso: $ramo" >&2; exit 1; }
git fetch -q "$remote" "$ramo"
head=$(git rev-parse "$remote/$ramo")
target=""; trovati=0
for c in $(git log --first-parent --format=%H --grep '^Origine: ' "$head"); do
  origin=$(git log -1 --format=%B "$c" | sed -n 's/^Origine: [^@]*@\([0-9a-f]*\)$/\1/p')
  if [ -n "$origin" ] && [ "${origin#"$versione"}" != "$origin" ]; then
    [ -z "$target" ] && target=$c
    trovati=$((trovati+1))
  fi
done
[ -n "$target" ] || { echo "$versione non risulta pubblicata su $ramo" >&2; exit 1; }
tree=$(git rev-parse "$target^{tree}")
if [ "$(git rev-parse "$head^{tree}")" = "$tree" ]; then echo "$ramo ha già questo contenuto" >&2; echo "$head"; exit 0; fi
msg=$(printf 'Ritorno alla versione %s\n\nContenuto di: %s\nAvviato da: %s (run %s)' "$versione" "$target" "${GITHUB_ACTOR:-locale}" "${GITHUB_RUN_ID:-locale}")
new=$(git commit-tree "$tree" -p "$head" -m "$msg")
[ "$(git rev-parse "$new^{tree}")" = "$tree" ] || { echo "Albero calcolato diverso dalla versione" >&2; exit 1; }
echo "Versione trovata in $target ($trovati pubblicazioni corrispondenti, uso la più recente)" >&2
git diff --stat "$head" "$new" | tail -1 >&2
if [ "$prova" = "--prova" ]; then echo "Prova: nessun push, $ramo resta su $head" >&2; else git push -q "$remote" "$new:refs/heads/$ramo"; fi
echo "$new"
