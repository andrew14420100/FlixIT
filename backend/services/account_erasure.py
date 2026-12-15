"""
Cancellazione completa dei dati di un account (diritto all'oblio, art. 17 GDPR).

Usata sia quando l'utente elimina il proprio account sia quando lo elimina un amministratore.
Restano solo i registri di sicurezza, che scadono da soli dopo 400 giorni e servono a
ricostruire eventuali abusi (legittimo interesse); il registro attività admin non contiene dati
dell'utente oltre al suo identificativo.
"""
from __future__ import annotations

from typing import Dict

# collezione -> campo che contiene l'id dell'utente
BY_FIELD = (
    ("user_lists", "user_id"),
    ("watch_progress", "user_id"),
    ("user_favorites", "user_id"),
    ("user_ratings", "user_id"),
    ("user_likes", "user_id"),
    ("notifications", "user_id"),
    ("title_requests", "user_id"),
    ("release_alerts", "user_id"),
    ("price_alerts", "user_id"),
    ("telegram_link_codes", "user_id"),
    ("mfa", "user_id"),
    ("invites", "user_id"),
)


def erase_user_data(db, user_id: str) -> Dict[str, int]:
    removed: Dict[str, int] = {}
    for name, field in BY_FIELD:
        removed[name] = db[name].delete_many({field: user_id}).deleted_count
    removed["telegram_links"] = db["telegram_links"].delete_many({"_id": user_id}).deleted_count
    # Sostegni alle richieste di titoli altrui: via l'id, conteggio riallineato.
    pulled = 0
    for doc in db["title_requests"].find({"supporters": user_id}, {"id": 1, "supporters": 1}):
        supporters = [s for s in doc.get("supporters") or [] if s != user_id]
        db["title_requests"].update_one({"id": doc["id"]}, {"$set": {
            "supporters": supporters, "support_count": len(supporters)}})
        pulled += 1
    removed["title_request_supports"] = pulled
    ticket_ids = [t["id"] for t in db["tickets"].find({"user_id": user_id}, {"id": 1}) if t.get("id")]
    if ticket_ids:
        removed["ticket_messages"] = db["ticket_messages"].delete_many({"ticket_id": {"$in": ticket_ids}}).deleted_count
    removed["tickets"] = db["tickets"].delete_many({"user_id": user_id}).deleted_count
    # Gli allegati restano nell'archivio esterno ma diventano irraggiungibili: si segnano come cancellati.
    removed["files"] = db["files"].update_many({"owner_id": user_id}, {"$set": {"is_deleted": True}}).modified_count
    return removed
