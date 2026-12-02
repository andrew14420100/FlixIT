#!/usr/bin/env bash
# Copia il database FlixIt di Emergent (MongoDB locale) nel cluster Atlas di doveguardarlo.eu
# e controlla che ogni collezione abbia lo stesso numero di documenti.
# La password viene chiesta a chi lancia lo script, non viene mostrata né salvata.
set -euo pipefail
trap 'echo "ERRORE: la copia si è fermata (riga $LINENO). Il messaggio di errore è qui sopra."' ERR
HOST="${ATLAS_HOST:-cluster0.hbeety2.mongodb.net}"
USER_NAME="${ATLAS_USER:-andcolaz_db_user}"
read -r -s -p "Password dell'utente $USER_NAME su Atlas: " ATLAS_PASSWORD; echo
ENC=$(ATLAS_PASSWORD="$ATLAS_PASSWORD" python3 -c 'import os,urllib.parse;print(urllib.parse.quote(os.environ["ATLAS_PASSWORD"],safe=""))')
URI="mongodb+srv://${USER_NAME}:${ENC}@${HOST}/?retryWrites=true&w=majority&appName=Cluster0"
unset ATLAS_PASSWORD
TMP=$(mktemp -d)
echo "[1/3] esporto il database locale FlixIt"
mongodump --quiet --uri "mongodb://localhost:27017" --db FlixIt --gzip --archive="$TMP/flixit.gz"
echo "[2/3] copio su Atlas ($HOST)"
mongorestore --verbose=1 --uri "$URI" --gzip --archive="$TMP/flixit.gz" --nsInclude 'FlixIt.*' --drop
echo "[3/3] confronto"
mongosh --quiet "mongodb://localhost:27017/FlixIt" --eval 'const o={};db.getCollectionNames().forEach(c=>o[c]=db[c].countDocuments());print(JSON.stringify(o))' > "$TMP/local.json"
mongosh --quiet "$URI" --eval 'const d=db.getSiblingDB("FlixIt");const o={};d.getCollectionNames().forEach(c=>o[c]=d[c].countDocuments());print(JSON.stringify(o))' > "$TMP/atlas.json"
python3 - "$TMP/local.json" "$TMP/atlas.json" <<'PY'
import json, sys
a = json.load(open(sys.argv[1])); b = json.load(open(sys.argv[2]))
diff = [c for c in a if a[c] != b.get(c)]
print(f"collezioni: {len(a)} locali, {len(b)} su Atlas; documenti locali {sum(a.values())}, su Atlas {sum(b.get(c,0) for c in a)}")
print("COPIA OK" if not diff else "DIFFERENZE: " + ", ".join(f"{c} {a[c]}/{b.get(c)}" for c in diff))
PY
rm -rf "$TMP"
echo "Per Render, MONGO_URL = mongodb+srv://${USER_NAME}:<password>@${HOST}/?retryWrites=true&w=majority&appName=Cluster0"
