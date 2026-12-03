"""Crea il superadmin dei test end-to-end sul database della CI (mai in produzione)."""
import os
import sys
import uuid
from datetime import datetime, timezone

import bcrypt
from pymongo import MongoClient

db_name = os.environ["DB_NAME"]
if not db_name.startswith("dg_ci"):
    sys.exit("per sicurezza il seed scrive solo su un database dg_ci*")
db = MongoClient(os.environ["MONGO_URL"])[db_name]
now = datetime.now(timezone.utc).isoformat()
db["users"].delete_many({"email": os.environ["E2E_ADMIN_EMAIL"]})
db["users"].insert_one({
    "id": str(uuid.uuid4()), "email": os.environ["E2E_ADMIN_EMAIL"], "name": "Superadmin E2E", "role": "superadmin",
    "password": bcrypt.hashpw(os.environ["E2E_ADMIN_PASSWORD"].encode(), bcrypt.gensalt()).decode(),
    "banned": False, "must_reset_password": False, "default_password_checked": True, "session_version": 0,
    "createdAt": now, "updatedAt": now,
})
print("superadmin di test pronto")
