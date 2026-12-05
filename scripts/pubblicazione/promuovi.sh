#!/usr/bin/env bash
# Crea su `produzione` un nuovo commit con il contenuto (albero) di SHA, senza riscrivere la cronologia.
# Uso: promuovi.sh SHA RAMO_ORIGINE "motivo" [remote]    — stampa il nuovo commit (o quello esistente)
set -euo pipefail
sha=$1; origine=$2; motivo=$3; remote=${4:-origin}
git fetch -q "$remote" produzione
parent=$(git rev-parse "$remote/produzione")
tree=$(git rev-parse "$sha^{tree}")
if [ "$(git rev-parse "$parent^{tree}")" = "$tree" ]; then
  echo "produzione ha già questo contenuto" >&2; echo "$parent"; exit 0
fi
msg=$(printf 'Pubblicazione di %s\n\nOrigine: %s@%s\nMotivo: %s\nQuality Gate: run %s\nAvviata da: %s' \
  "${sha::8}" "$origine" "$(git rev-parse "$sha")" "$motivo" "${GITHUB_RUN_ID:-locale}" "${GITHUB_ACTOR:-locale}")
new=$(git commit-tree "$tree" -p "$parent" -m "$msg")
git push -q "$remote" "$new:refs/heads/produzione"
echo "$new"
