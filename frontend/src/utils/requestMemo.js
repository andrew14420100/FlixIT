// Memoria breve delle risposte GET del catalogo, condivisa tra componenti che chiedono lo stesso indirizzo.
//
// Prima si conservava l'oggetto Response originale e si restituiva response.clone(): il corpo
// dell'originale non veniva mai letto, quindi il browser lo teneva tutto in memoria per ogni voce,
// e le voci scadute non venivano mai tolte. Qui si conservano i byte una sola volta, con un numero
// massimo di voci e un tetto in byte, e ogni chiamante riceve una Response nuova.

export function createRequestMemo({ maxEntries = 120, maxBytes = 8 * 1024 * 1024, makeResponse } = {}) {
  const entries = new Map(); // key -> { expiresAt, promise, bytes }
  let totalBytes = 0;
  const build = makeResponse || ((snap) => new Response(snap.body, { status: snap.status, statusText: snap.statusText, headers: snap.headers }));

  const drop = (key) => {
    const entry = entries.get(key);
    if (!entry) return;
    totalBytes -= entry.bytes || 0;
    entries.delete(key);
  };

  const prune = (now) => {
    for (const [key, entry] of entries) if (entry.expiresAt <= now) drop(key);
    // Map mantiene l'ordine di inserimento/rinnovo: le prime sono le meno recenti.
    for (const key of entries.keys()) {
      if (entries.size <= maxEntries && totalBytes <= maxBytes) break;
      drop(key);
    }
  };

  async function snapshot(response) {
    const body = await response.arrayBuffer();
    return { status: response.status, statusText: response.statusText, headers: [...response.headers.entries()], body };
  }

  /**
   * Restituisce una Response per `key`: dalla memoria se valida, altrimenti chiamando `load()`.
   * Le risposte non riuscite non restano in memoria.
   */
  async function get(key, ttlMs, load) {
    const now = Date.now();
    const hit = entries.get(key);
    if (hit && hit.expiresAt > now) {
      entries.delete(key);
      entries.set(key, hit); // rinnovo LRU
      try {
        const shared = await hit.promise;
        // Una risposta di errore appartiene a chi l'ha chiesta: gli altri fanno la propria richiesta.
        if (shared.passthrough) return load();
        return build(shared);
      } catch {
        drop(key); // la richiesta condivisa è fallita (o annullata da chi l'aveva avviata): si riprova
      }
    } else if (hit) {
      drop(key);
    }
    const entry = { expiresAt: now + ttlMs, bytes: 0, promise: null };
    entry.promise = Promise.resolve()
      .then(load)
      .then(async (response) => {
        if (!response.ok) {
          if (entries.get(key) === entry) drop(key);
          return { passthrough: response };
        }
        const snap = await snapshot(response);
        if (entries.get(key) === entry) {
          entry.bytes = snap.body.byteLength;
          totalBytes += entry.bytes;
          prune(Date.now());
        }
        return snap;
      })
      .catch((error) => {
        if (entries.get(key) === entry) drop(key);
        throw error;
      });
    entries.set(key, entry);
    prune(now);
    const result = await entry.promise;
    if (result.passthrough) return result.passthrough;
    return build(result);
  }

  return {
    get,
    size: () => entries.size,
    bytes: () => totalBytes,
    clear: () => { entries.clear(); totalBytes = 0; },
  };
}
