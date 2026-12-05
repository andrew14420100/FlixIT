import { createRequestMemo } from "./requestMemo";

const fakeResponse = (text, status = 200) => {
  const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0)); // ASCII: niente TextEncoder in jsdom
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    headers: new Map([["content-type", "application/json"]]),
    arrayBuffer: async () => bytes.buffer,
  };
};
const makeResponse = (snap) => ({ status: snap.status, text: String.fromCharCode(...new Uint8Array(snap.body)) });

describe("memoria delle richieste del catalogo", () => {
  it("una sola richiesta per chiamate uguali e ognuno riceve una risposta propria", async () => {
    const memo = createRequestMemo({ makeResponse });
    let calls = 0;
    const load = async () => { calls += 1; return fakeResponse('{"n":1}'); };
    const [a, b] = await Promise.all([memo.get("k", 60000, load), memo.get("k", 60000, load)]);
    expect(calls).toBe(1);
    expect(a).not.toBe(b);
    expect(a.text).toBe('{"n":1}');
  });

  it("rispetta il numero massimo di voci", async () => {
    const memo = createRequestMemo({ maxEntries: 3, makeResponse });
    for (let i = 0; i < 10; i += 1) await memo.get(`k${i}`, 60000, async () => fakeResponse("x"));
    expect(memo.size()).toBe(3);
  });

  it("rispetta il tetto in byte", async () => {
    const memo = createRequestMemo({ maxEntries: 100, maxBytes: 1000, makeResponse });
    for (let i = 0; i < 10; i += 1) await memo.get(`k${i}`, 60000, async () => fakeResponse("y".repeat(300)));
    expect(memo.bytes()).toBeLessThanOrEqual(1000);
  });

  it("le voci scadute vengono rimosse e richieste di nuovo", async () => {
    const memo = createRequestMemo({ makeResponse });
    let calls = 0;
    const load = async () => { calls += 1; return fakeResponse("z"); };
    await memo.get("k", -1, load);
    await memo.get("k", 60000, load);
    expect(calls).toBe(2);
  });

  it("le risposte di errore non restano in memoria", async () => {
    const memo = createRequestMemo({ makeResponse });
    let calls = 0;
    const load = async () => { calls += 1; return fakeResponse("{}", 503); };
    const first = await memo.get("k", 60000, load);
    expect(first.status).toBe(503);
    await memo.get("k", 60000, load);
    expect(calls).toBe(2);
    expect(memo.size()).toBe(0);
  });

  it("se la richiesta condivisa fallisce, chi aspettava riprova da solo", async () => {
    const memo = createRequestMemo({ makeResponse });
    let calls = 0;
    const load = async () => {
      calls += 1;
      if (calls === 1) throw Object.assign(new Error("annullata"), { name: "AbortError" });
      return fakeResponse("ok");
    };
    const first = memo.get("k", 60000, load);
    const second = memo.get("k", 60000, load);
    await expect(first).rejects.toThrow("annullata");
    expect((await second).text).toBe("ok");
  });
});
