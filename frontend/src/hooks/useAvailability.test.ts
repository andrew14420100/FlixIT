// @ts-nocheck
import { filterAvailableAsync } from "./useAvailability";

// Ricerca e righe del sito mostrano solo titoli già usciti sulle piattaforme italiane:
// la decisione è del server (/api/public/availability), il filtro qui deve rispettarla
// e, se il server non risponde, non mostrare nulla piuttosto che titoli non usciti.
let requests;
function serverReplies(reply) {
  requests = [];
  global.fetch = (url, opts) => {
    requests.push({ url: String(url), body: JSON.parse(opts.body) });
    if (reply instanceof Error) return Promise.reject(reply);
    return Promise.resolve({ ok: reply !== null, json: () => Promise.resolve(reply) });
  };
}

describe("Solo titoli disponibili (ricerca e righe)", () => {
  test("mostra i titoli disponibili e nasconde quelli non usciti", async () => {
    serverReplies({ catalog_loaded: true, available: [{ type: "movie", id: 101 }, { type: "tv", id: 201 }], unavailable: [{ type: "movie", id: 102 }] });
    const results = [
      { id: 101, media_type: "movie", title: "Uscito" },
      { id: 102, media_type: "movie", title: "Non ancora uscito" },
      { id: 201, media_type: "tv", name: "Serie uscita" },
    ];
    const shown = await filterAvailableAsync(results);
    expect(shown.map((r) => r.id)).toEqual([101, 201]);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe("/api/public/availability");
    expect(requests[0].body.items).toEqual([{ type: "movie", id: 101 }, { type: "movie", id: 102 }, { type: "tv", id: 201 }]);
  });

  test("i titoli già verificati non vengono richiesti di nuovo", async () => {
    serverReplies({ catalog_loaded: true, available: [{ type: "movie", id: 301 }], unavailable: [] });
    await filterAvailableAsync([{ id: 301, media_type: "movie" }]);
    serverReplies({ catalog_loaded: true, available: [], unavailable: [] });
    const shown = await filterAvailableAsync([{ id: 301, media_type: "movie" }]);
    expect(shown.map((r) => r.id)).toEqual([301]);
    expect(requests).toHaveLength(0);
  });

  test("catalogo non ancora caricato sul server: nessun risultato", async () => {
    serverReplies({ catalog_loaded: false, available: [{ type: "movie", id: 401 }] });
    expect(await filterAvailableAsync([{ id: 401, media_type: "movie" }])).toEqual([]);
  });

  test("server in errore o irraggiungibile: nessun risultato", async () => {
    serverReplies(null);
    expect(await filterAvailableAsync([{ id: 501, media_type: "movie" }])).toEqual([]);
    serverReplies(new Error("rete assente"));
    expect(await filterAvailableAsync([{ id: 502, media_type: "tv" }])).toEqual([]);
  });

  test("elementi senza id vengono scartati", async () => {
    serverReplies({ catalog_loaded: true, available: [], unavailable: [] });
    expect(await filterAvailableAsync([{ title: "senza id" }])).toEqual([]);
    expect(await filterAvailableAsync([])).toEqual([]);
  });
});
