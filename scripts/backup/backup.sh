#!/usr/bin/env bash
# FlixIT - backup completo prima di una modifica importante.
# Crea in /app/.backups/<nome>-<data>/:
#   app.tar.gz                   tutto /app (codice, .git, .env, file non salvati), senza node_modules/build
#   frontend-node_modules.tar.gz dipendenze del frontend installate
#   mongo-local.archive.gz       dump completo del MongoDB locale
#   mongo-remote.archive.gz      dump del MongoDB di MONGO_URL, se raggiungibile
#   pip-freeze.txt, supervisord.conf, INFO.txt, SHA256SUMS
# e in Git: un tag sul commit attuale + un branch con le modifiche non ancora salvate.
# I file del backup restano solo sul server (.backups/ è escluso da Git): contengono .env.
set -euo pipefail
NAME="${1:-backup}"
TS="$(date -u +%Y%m%d-%H%M%S)"
APP=/app
DEST="$APP/.backups/$NAME-$TS"
mkdir -p "$DEST"
chmod 700 "$APP/.backups" "$DEST"
cd "$APP"
grep -qx '.backups/' .git/info/exclude 2>/dev/null || echo '.backups/' >> .git/info/exclude

BRANCH="$(git rev-parse --abbrev-ref HEAD)"
HEAD_SHA="$(git rev-parse HEAD)"
TAG="backup/$NAME-$TS"
git tag -a "$TAG" -m "Punto di ripristino $NAME ($TS) su $BRANCH" "$HEAD_SHA"
# Modifiche non salvate (file tracciati) come commit, senza toccare i file di lavoro.
WIP="$(git stash create "backup $NAME $TS: modifiche non salvate" || true)"
WIP_BRANCH=""
if [ -n "$WIP" ]; then
  WIP_BRANCH="backup/$NAME-$TS-wip"
  git branch "$WIP_BRANCH" "$WIP"
fi

echo "[1/5] archivio di /app"
tar --exclude=./.backups --exclude=./frontend/node_modules --exclude=./frontend/build \
    -czf "$DEST/app.tar.gz" -C "$APP" .
echo "[2/5] dipendenze frontend"
tar -czf "$DEST/frontend-node_modules.tar.gz" -C "$APP/frontend" node_modules
echo "[3/5] database locale"
mongodump --quiet --uri "mongodb://localhost:27017" --gzip --archive="$DEST/mongo-local.archive.gz"
echo "[4/5] database remoto (MONGO_URL), se raggiungibile"
REMOTE_STATUS="non configurato"
MONGO_URL_VALUE="$(grep -E '^MONGO_URL=' backend/.env 2>/dev/null | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' || true)"
if [ -n "$MONGO_URL_VALUE" ] && [ "${MONGO_URL_VALUE#mongodb://localhost}" = "$MONGO_URL_VALUE" ]; then
  if timeout 90 mongodump --quiet --uri "$MONGO_URL_VALUE" --gzip --archive="$DEST/mongo-remote.archive.gz" >/dev/null 2>&1; then
    REMOTE_STATUS="salvato"
  else
    rm -f "$DEST/mongo-remote.archive.gz"; REMOTE_STATUS="non raggiungibile"
  fi
fi
echo "[5/5] configurazione di sistema"
(python3 -m pip freeze 2>/dev/null || true) > "$DEST/pip-freeze.txt"
cp /etc/supervisor/conf.d/supervisord.conf "$DEST/" 2>/dev/null || true
{
  echo "creato_utc=$TS"; echo "branch=$BRANCH"; echo "commit=$HEAD_SHA"; echo "tag=$TAG"
  echo "wip_branch=${WIP_BRANCH:-nessuna modifica tracciata non salvata}"
  echo "db_remoto=$REMOTE_STATUS"
  echo "--- git status ---"; git status --short
} > "$DEST/INFO.txt"
cp "$(dirname "$0")"/backup.sh "$(dirname "$0")"/verify.sh "$(dirname "$0")"/restore.sh "$DEST/"
(cd "$DEST" && sha256sum ./*.gz ./*.txt ./*.conf ./*.sh 2>/dev/null > SHA256SUMS)
chmod 600 "$DEST"/*; chmod 700 "$DEST"/*.sh
echo "BACKUP_DIR=$DEST"
