// @ts-nocheck
import { describeProblem, problemFromError, problemFromMediaError, problemFromStatus, worse } from "./playbackErrors";

describe("classificazione degli errori del player", () => {
  it("un errore del server non diventa «contenuto mancante»", () => {
    expect(problemFromStatus(502)).toBe("server_unreachable");
    expect(problemFromStatus(503)).toBe("server_unreachable");
    expect(problemFromStatus(500)).toBe("server_unreachable");
    expect(problemFromStatus(404)).toBe("not_available");
    expect(problemFromStatus(200)).toBeNull();
  });

  it("riconosce autenticazione e timeout", () => {
    expect(problemFromStatus(401)).toBe("auth");
    expect(problemFromStatus(403)).toBe("auth");
    expect(problemFromStatus(504)).toBe("timeout");
  });

  it("distingue il nostro timeout dall'annullamento per cambio pagina", () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    expect(problemFromError(abort, true)).toBe("timeout");
    expect(problemFromError(abort, false)).toBe("cancelled");
    expect(problemFromError(new TypeError("Failed to fetch"), false)).toBe("server_unreachable");
  });

  it("riconosce il formato non supportato dal browser", () => {
    expect(problemFromMediaError(4)).toBe("unsupported_format");
    expect(problemFromMediaError(3)).toBe("playback");
  });

  it("un guasto temporaneo prevale su «non disponibile»", () => {
    expect(worse("not_available", "server_unreachable")).toBe("server_unreachable");
    expect(worse("server_unreachable", "not_available")).toBe("server_unreachable");
  });

  it("propone di riprovare solo quando ha senso", () => {
    expect(describeProblem({ kind: "server_unreachable" }).retry).toBe(true);
    expect(describeProblem({ kind: "timeout" }).retry).toBe(true);
    expect(describeProblem({ kind: "not_available" }).retry).toBe(false);
    expect(describeProblem({ kind: "auth" }).retry).toBe(false);
    expect(describeProblem({ kind: "not_available", message: "Testo" }).message).toBe("Testo");
  });
});
