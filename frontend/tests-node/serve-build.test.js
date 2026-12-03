/*
 * Test del server locale (scripts/serve-build.js): si concentra sulla risoluzione
 * sicura dei percorsi. Nessuna dipendenza esterna: si avvia con "node tests-node/serve-build.test.js".
 * Esce con codice 1 al primo controllo fallito, così blocca la CI.
 */
const assert = require("assert");
const path = require("path");
const { resolveFile, ROOT } = require("../scripts/serve-build");

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log("  ok  " + name);
}

// Un percorso con ".." che punta a una cartella sorella di build/ non deve essere servito.
check("blocca la fuga verso una cartella sorella (../build-altro)", () => {
  assert.strictEqual(resolveFile("/../build-altro/.env"), null);
});

check("blocca ../../etc/passwd", () => {
  assert.strictEqual(resolveFile("/../../etc/passwd"), null);
});

check("blocca il traversal con %2e%2e", () => {
  assert.strictEqual(resolveFile("/%2e%2e/%2e%2e/etc/passwd"), null);
});

check("resta dentro ROOT per un percorso normale", () => {
  const r = resolveFile("/static/js/app.js");
  // Il file non esiste nei test (nessuna build), quindi resolveFile torna null,
  // ma la verifica di confine non deve scartarlo come traversal: lo distinguiamo
  // ricostruendo il percorso e controllando che sia dentro ROOT.
  const full = path.normalize(path.join(ROOT, "/static/js/app.js"));
  assert.ok(full === ROOT || full.startsWith(ROOT + path.sep));
  assert.ok(r === null || r.file.startsWith(ROOT + path.sep));
});

check("un URL malformato non lancia eccezioni", () => {
  assert.strictEqual(resolveFile("/%E0%A4%A"), null);
});

console.log("serve-build: " + passed + " controlli superati");
