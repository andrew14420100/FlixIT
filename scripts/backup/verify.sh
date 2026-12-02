#!/usr/bin/env bash
# Verifica che un backup sia davvero utilizzabile: checksum, estrazione completa in una
# cartella di prova confrontata con /app, git fsck, ripristino del database in un db di prova.
set -euo pipefail
DEST="${1:?uso: verify.sh /app/.backups/<cartella>}"
TEST="$(mktemp -d /tmp/flixit-restore-test.XXXX)"
cd "$DEST"
echo "== checksum"; sha256sum -c --quiet SHA256SUMS && echo "OK"
echo "== estrazione codice"; tar -xzf app.tar.gz -C "$TEST"
echo "== confronto con /app (nessuna riga = identico)"
diff -rq --no-dereference -x .backups -x node_modules -x build -x .ruff_cache -x __pycache__ -x logs /app "$TEST" | grep -v '^Only in /app/trailers-data' || true
echo "== git fsck"; git -C "$TEST" fsck --no-progress --connectivity-only >/dev/null && echo "OK"
echo "== commit e tag nel backup"; git -C "$TEST" log --oneline -1; git -C "$TEST" tag -l 'backup/*' | tail -3
echo "== .env presenti"; ls "$TEST/backend/.env" "$TEST/frontend/.env"
echo "== dipendenze"; tar -tzf frontend-node_modules.tar.gz | grep -c '/package.json$' | sed 's/^/pacchetti: /'
echo "== database locale: ripristino di prova in FlixIt_restoretest"
mongorestore --quiet --uri "mongodb://localhost:27017" --gzip --archive=mongo-local.archive.gz \
  --nsInclude 'FlixIt.*' --nsFrom 'FlixIt.*' --nsTo 'FlixIt_restoretest.*' --drop
mongosh --quiet "mongodb://localhost:27017" --eval '
  const a = db.getSiblingDB("FlixIt"), b = db.getSiblingDB("FlixIt_restoretest"); let bad = 0, n = 0;
  a.getCollectionNames().forEach(c => { n++; const x = a[c].countDocuments(), y = b[c].countDocuments(); if (x !== y) { bad++; print("DIVERSO " + c + ": " + x + " vs " + y); } });
  print("collezioni confrontate: " + n + ", differenze: " + bad); b.dropDatabase();'
rm -rf "$TEST"
echo "VERIFICA_COMPLETATA"
