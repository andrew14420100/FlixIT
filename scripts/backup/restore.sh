#!/usr/bin/env bash
# FlixIT - ripristino COMPLETO di un backup creato da backup.sh.
# Rimette /app (codice, .git, .env, file non salvati), le dipendenze e il database locale
# esattamente com'erano, poi ricompila e riavvia il sito.
# Uso: bash restore.sh /app/.backups/<cartella> --si
set -euo pipefail
DEST="${1:?uso: restore.sh /app/.backups/<cartella> --si}"
[ "${2:-}" = "--si" ] || { echo "Aggiungi --si per confermare: sovrascrive /app e il database."; exit 1; }
cd "$DEST" && sha256sum -c --quiet SHA256SUMS
supervisorctl stop frontend backend || true
find /app -mindepth 1 -maxdepth 1 ! -name .backups -exec rm -rf {} +
tar -xzf "$DEST/app.tar.gz" -C /app
tar -xzf "$DEST/frontend-node_modules.tar.gz" -C /app/frontend
mongorestore --quiet --uri "mongodb://localhost:27017" --gzip --archive="$DEST/mongo-local.archive.gz" --drop
(cd /app/frontend && GENERATE_SOURCEMAP=false CI=false yarn build >/tmp/restore-build.log 2>&1)
supervisorctl start backend frontend
echo "RIPRISTINO_COMPLETATO: $(git -C /app log --oneline -1)"
