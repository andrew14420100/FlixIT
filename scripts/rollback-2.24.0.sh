#!/usr/bin/env bash
# Ritorno alla 2.23.5: revert del commit di unione della 2.24.0 su integrazione-webtorrent e main.
# Senza --push prepara solo i commit in locale. Vedi docs/ROLLBACK-2.24.0.md.
set -euo pipefail
MERGE="${1:?uso: scripts/rollback-2.24.0.sh <commit di unione> [--push]}"
PUSH="${2:-}"
git fetch origin integrazione-webtorrent main
for BRANCH in integrazione-webtorrent main; do
  git checkout -B "rollback-$BRANCH" "origin/$BRANCH"
  if git cat-file -p "$MERGE" | grep -c '^parent' | grep -q 2; then
    git revert --no-edit -m 1 "$MERGE"
  else
    git revert --no-edit "$MERGE"
  fi
  echo "Pronto: rollback-$BRANCH ($(git log -1 --format=%h))"
  if [ "$PUSH" = "--push" ]; then git push origin "rollback-$BRANCH:$BRANCH"; fi
done
[ "$PUSH" = "--push" ] || echo "Nulla pubblicato. Ripeti con --push dopo l'approvazione."
