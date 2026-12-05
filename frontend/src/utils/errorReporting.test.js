import { createErrorReporter } from "./errorReporting";

describe("segnalazione degli errori del browser", () => {
  it("al massimo 5 per pagina e senza duplicati", () => {
    const sent = [];
    const report = createErrorReporter({ send: (p) => sent.push(p) });
    for (let i = 0; i < 3; i += 1) report("error", new Error("uguale"), { source: "/static/js/main.js", line: 1 });
    for (let i = 0; i < 10; i += 1) report("error", new Error(`diverso ${i}`));
    expect(sent.length).toBe(5);
    expect(sent.filter((p) => p.message === "uguale").length).toBe(1);
  });

  it("niente parametri negli indirizzi e niente richieste annullate", () => {
    const sent = [];
    const report = createErrorReporter({ send: (p) => sent.push(p) });
    report("error", new Error("x"), { source: "https://doveguardarlo.eu/static/js/a.js?token=segreto#h" });
    report("promise", Object.assign(new Error("stop"), { name: "AbortError" }));
    expect(sent.length).toBe(1);
    expect(sent[0].source).toBe("https://doveguardarlo.eu/static/js/a.js");
  });
});
