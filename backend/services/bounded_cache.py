"""Cache in memoria con limiti reali: numero di voci, byte stimati e scadenza.

Su Render Free il processo ha 512 MiB. Le cache precedenti avevano solo un limite di voci
(4000 risposte TMDB complete, crediti inclusi): con i crawler che chiedono titoli sempre diversi
crescevano fino all'esaurimento della memoria. Qui ogni voce dichiara quanto pesa e la cache
espelle le meno usate di recente quando supera il budget in byte.

Il peso di un oggetto JSON già decodificato si stima dai byte della risposta: un JSON TMDB
occupa in Python circa 3,2 volte i suoi byte (misurato su Avengers: Endgame, 243 KB → 784 KB).
"""
import json
import time
from collections import OrderedDict
from typing import Any, Hashable, Optional

PY_JSON_FACTOR = 3.3
_registry: "dict[str, BoundedCache]" = {}


def json_weight(raw_len: int) -> int:
    return int(raw_len * PY_JSON_FACTOR) + 200


def object_weight(value: Any) -> int:
    """Stima per gli oggetti costruiti dal backend (una sola serializzazione, all'inserimento)."""
    try:
        return json_weight(len(json.dumps(value, default=str, ensure_ascii=False)))
    except (TypeError, ValueError):
        return 64 * 1024


class BoundedCache:
    def __init__(self, name: str, max_bytes: int, max_items: int, ttl: Optional[float] = None):
        self.name, self.max_bytes, self.max_items, self.ttl = name, max_bytes, max_items, ttl
        self._data: "OrderedDict[Hashable, tuple]" = OrderedDict()  # key -> (stored_at, weight, value)
        self.bytes = 0
        self.hits = self.misses = self.evictions = 0
        _registry[name] = self

    def __len__(self):
        return len(self._data)

    def __contains__(self, key):
        return key in self._data

    def get_entry(self, key):
        """(stored_at monotonic, value) senza controllare la scadenza: serve per lo stale-if-error."""
        item = self._data.get(key)
        if item is None:
            self.misses += 1
            return None
        self._data.move_to_end(key)
        self.hits += 1
        return item[0], item[2]

    def get(self, key, max_age: Optional[float] = None):
        entry = self.get_entry(key)
        if entry is None:
            return None
        limit = max_age if max_age is not None else self.ttl
        if limit is not None and time.monotonic() - entry[0] > limit:
            return None
        return entry[1]

    def set(self, key, value, weight: Optional[int] = None):
        weight = object_weight(value) if weight is None else int(weight)
        if weight > self.max_bytes // 4:
            return False  # una sola risposta enorme non deve svuotare la cache
        old = self._data.pop(key, None)
        if old is not None:
            self.bytes -= old[1]
        self._data[key] = (time.monotonic(), weight, value)
        self.bytes += weight
        self._shrink()
        return True

    def pop(self, key):
        old = self._data.pop(key, None)
        if old is not None:
            self.bytes -= old[1]
        return old

    def clear(self):
        self._data.clear()
        self.bytes = 0

    def purge_expired(self, older_than: Optional[float] = None) -> int:
        limit = older_than if older_than is not None else self.ttl
        if limit is None:
            return 0
        now, removed = time.monotonic(), 0
        for key in [k for k, (at, _, _) in self._data.items() if now - at > limit]:
            self.pop(key)
            removed += 1
        return removed

    def shrink_to(self, fraction: float) -> None:
        """Espelle le voci meno usate finché il peso scende alla frazione indicata (memoria alta)."""
        target = int(self.bytes * fraction)
        while self._data and self.bytes > target:
            _, (_, weight, _) = self._data.popitem(last=False)
            self.bytes -= weight
            self.evictions += 1

    def _shrink(self):
        while self._data and (self.bytes > self.max_bytes or len(self._data) > self.max_items):
            _, (_, weight, _) = self._data.popitem(last=False)
            self.bytes -= weight
            self.evictions += 1

    def stats(self) -> dict:
        return {"voci": len(self._data), "mib_stimati": round(self.bytes / 1048576, 1),
                "limite_mib": round(self.max_bytes / 1048576, 1), "hit": self.hits, "miss": self.misses,
                "espulsioni": self.evictions}


def all_stats() -> dict:
    return {name: cache.stats() for name, cache in sorted(_registry.items())}


def purge_all() -> int:
    return sum(cache.purge_expired() for cache in list(_registry.values()))
