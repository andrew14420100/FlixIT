"""Cache con limite in byte: senza questi limiti il backend esauriva i 512 MiB di Render (5 dicembre 2026)."""
import time

from services.bounded_cache import BoundedCache, json_weight, object_weight


def test_espelle_le_voci_meno_usate_oltre_il_budget():
    cache = BoundedCache("prova-budget", max_bytes=1000, max_items=100)
    for i in range(10):
        cache.set(i, f"v{i}", 200)
    assert cache.bytes <= 1000
    assert len(cache) == 5
    assert cache.get(0) is None and cache.get(9) == "v9"


def test_lettura_rinnova_la_voce():
    cache = BoundedCache("prova-lru", max_bytes=10**6, max_items=3)
    for i in range(3):
        cache.set(i, i, 200)
    assert cache.get(0) == 0  # 0 diventa la più recente
    cache.set(3, 3, 200)
    assert 0 in cache and 1 not in cache


def test_limite_di_voci():
    cache = BoundedCache("prova-voci", max_bytes=10**9, max_items=3)
    for i in range(10):
        cache.set(i, i, 1)
    assert len(cache) == 3


def test_risposta_enorme_non_svuota_la_cache():
    cache = BoundedCache("prova-enorme", max_bytes=1000, max_items=100)
    cache.set("a", "a", 100)
    assert cache.set("enorme", "x", 900) is False
    assert "a" in cache and "enorme" not in cache


def test_scadenza_e_pulizia():
    cache = BoundedCache("prova-ttl", max_bytes=10**6, max_items=100, ttl=0.05)
    cache.set("k", "v", 10)
    assert cache.get("k") == "v"
    time.sleep(0.08)
    assert cache.get("k") is None
    assert cache.get_entry("k")[1] == "v"  # la copia scaduta resta per lo stale-if-error
    assert cache.purge_expired() == 1
    assert len(cache) == 0 and cache.bytes == 0


def test_sostituzione_aggiorna_il_peso():
    cache = BoundedCache("prova-peso", max_bytes=10**6, max_items=100)
    cache.set("k", "v", 500)
    cache.set("k", "v2", 100)
    assert cache.bytes == 100


def test_riduzione_per_memoria_alta():
    cache = BoundedCache("prova-riduzione", max_bytes=10**6, max_items=100)
    for i in range(10):
        cache.set(i, i, 100)
    cache.shrink_to(0.5)
    assert cache.bytes <= 500 and 9 in cache


def test_stima_dei_pesi():
    assert json_weight(1000) > 3000  # un JSON decodificato pesa circa 3,2 volte i suoi byte
    assert object_weight({"a": "x" * 1000}) > 3000
