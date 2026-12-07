#!/usr/bin/env bash
# Crea sul ramo di pubblicazione un nuovo commit con il contenuto (albero) di SHA, senza riscrivere la cronologia.
# Uso: promuovi.sh SHA RAMO_ORIGINE "motivo" [remote]   — stampa il nuovo commit (o quello esistente)
# RAMO (variabile d'ambiente, predefinito «produzione») permette la prova su un ramo di collaudo.
set -euo pipefail
sha=$1; origine=$2; motivo=$3; remote=${4:-origin}
ramo=${RAMO:-produzione}
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "Commit non valido" >&2; exit 1; }
[[ "$ramo" =~ ^(produzione|prova-pubblicazione)$ ]] || { echo "Ramo di destinazione non ammesso: $ramo" >&2; exit 1; }
[[ "$origine" =~ ^[A-Za-z0-9._/-]{1,100}$ ]] || { echo "Ramo di origine non valido" >&2; exit 1; }
git fetch -q "$remote" "$ramo"
parent=$(git rev-parse "$remote/$ramo")
tree=$(git rev-parse "$sha^{tree}")
if [ "$(git rev-parse "$parent^{tree}")" = "$tree" ]; then
  echo "$ramo ha già questo contenuto" >&2; echo "$parent"; exit 0
fi
msg=$(printf 'Pubblicazione di %s\n\nOrigine: %s@%s\nMotivo: %s\nQuality Gate: run %s\nAvviata da: %s' \
  "${sha::8}" "$origine" "$sha" "$motivo" "${GITHUB_RUN_ID:-locale}" "${GITHUB_ACTOR:-locale}")
new=$(git commit-tree "$tree" -p "$parent" -m "$msg")
git push -q "$remote" "$new:refs/heads/$ramo"
echo "$new"
