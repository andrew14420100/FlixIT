// @ts-nocheck
import { keyOf, onProviders, providersOf, requestProviders, useUserFeatures } from "./userFeatures";
import { useAuthModal } from "./authModal";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let calls;

function mockFetch(handler) {
  calls = [];
  global.fetch = (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method || "GET", body: opts.body ? JSON.parse(opts.body) : undefined });
    const data = handler ? handler(String(url), opts) : {};
    return Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
  };
}

beforeEach(() => {
  localStorage.clear();
  mockFetch();
  useUserFeatures.setState({ release: [], price: [], platforms: [], onlyMine: false });
});

describe("Le mie piattaforme", () => {
  test("chiave titolo coerente tra film e serie", () => {
    expect(keyOf("tv", "42")).toBe("tv:42");
    expect(keyOf("movie", 7)).toBe("movie:7");
    expect(keyOf(undefined, 7)).toBe("movie:7");
  });

  test("senza account si salvano solo nel browser", async () => {
    await useUserFeatures.getState().savePlatforms(["Netflix", "NOW"]);
    expect(JSON.parse(localStorage.getItem("dg:my-platforms"))).toEqual(["Netflix", "NOW"]);
    expect(useUserFeatures.getState().platforms).toEqual(["Netflix", "NOW"]);
    expect(calls).toHaveLength(0);
  });

  test("con account si salvano anche sul server", async () => {
    localStorage.setItem("user_token", "tok");
    await useUserFeatures.getState().savePlatforms(["Disney+"]);
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("PUT");
    expect(calls[0].url.endsWith("/api/user/platforms")).toBe(true);
    expect(calls[0].body).toEqual({ platforms: ["Disney+"] });
  });

  test("il filtro «Solo le mie» resta ricordato", () => {
    useUserFeatures.getState().setOnlyMine(true);
    expect(localStorage.getItem("dg:only-mine")).toBe("1");
    useUserFeatures.getState().setOnlyMine(false);
    expect(localStorage.getItem("dg:only-mine")).toBe("0");
  });
});

describe("Avvisami quando esce", () => {
  test("senza account apre l'accesso e non chiama il server", async () => {
    // openModal porta alla pagina /accedi: qui basta verificare che venga chiesto l'accesso.
    const openModal = jest.fn();
    useAuthModal.setState({ openModal });
    await useUserFeatures.getState().toggleRelease({ type: "movie", id: 5, title: "X" });
    expect(useUserFeatures.getState().release).toEqual([]);
    expect(calls).toHaveLength(0);
    expect(openModal.mock.calls).toEqual([["login"]]);
  });

  test("con account attiva e poi disattiva l'avviso", async () => {
    localStorage.setItem("user_token", "tok");
    const item = { type: "tv", id: 9, title: "Serie" };
    await useUserFeatures.getState().toggleRelease(item);
    expect(useUserFeatures.getState().release).toEqual(["tv:9"]);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].body).toEqual({ type: "tv", tmdbId: 9, title: "Serie" });
    await useUserFeatures.getState().toggleRelease(item);
    expect(useUserFeatures.getState().release).toEqual([]);
    expect(calls[1].method).toBe("DELETE");
    expect(calls[1].url.endsWith("/api/user/alerts/release/tv/9")).toBe(true);
  });
});

describe("Piattaforme di ogni titolo (filtri in home, catalogo e ricerca)", () => {
  test("richieste raggruppate in un'unica chiamata, senza duplicati", async () => {
    mockFetch(() => ({ providers: { "movie:1": ["Netflix"], "tv:2": ["Prime Video", "NOW"] } }));
    let notified = 0;
    const stop = onProviders(() => { notified += 1; });
    requestProviders(["movie:1", "tv:2", "movie:1"]);
    requestProviders(["movie:3"]);
    await wait(250);
    stop();
    expect(calls).toHaveLength(1);
    expect(calls[0].url.endsWith("/api/public/providers")).toBe(true);
    expect(calls[0].body.items).toEqual([{ type: "movie", id: 1 }, { type: "tv", id: 2 }, { type: "movie", id: 3 }]);
    expect(providersOf("tv:2")).toEqual(["Prime Video", "NOW"]);
    // Un titolo senza piattaforme in Italia resta in cache come lista vuota: non si richiede di nuovo.
    expect(providersOf("movie:3")).toEqual([]);
    expect(notified).toBe(1);
    requestProviders(["movie:1", "movie:3"]);
    await wait(200);
    expect(calls).toHaveLength(1);
  });
});
