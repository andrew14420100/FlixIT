// @ts-nocheck
import { act } from "react";
import { createRoot } from "react-dom/client";
import { CryptoSettingsCard } from "./PaymentsPage";

const jsonResponse = (data, status = 200) => ({
  ok: status >= 200 && status < 300, status, json: async () => data,
});

async function renderCard() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(host);
  await act(async () => { root.render(<CryptoSettingsCard onSnack={() => {}} />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  return {
    host,
    cleanup: () => {
      act(() => root.unmount());
      host.remove();
      globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
    },
  };
}

const setValue = async (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype, "value").set;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

test("admin crypto: carica, avvisa su chiave privata e salva solo campi pubblici", async () => {
  const saved = {
    enabled: true, payment_url: "https://pay.example.com/crypto/andrea",
    network: "Tron (TRC20)", currency: "USDT",
    address: "TXYZabc1234567890publicAddress", instructions: "",
  };
  global.fetch = jest.fn(async (url, opts = {}) => {
    if (String(url) === "/api/admin/crypto-payment" && opts.method === "PUT") {
      return jsonResponse(JSON.parse(opts.body));
    }
    if (String(url) === "/api/admin/crypto-payment") {
      return jsonResponse({ enabled: false, payment_url: "", network: "", currency: "", address: "", instructions: "" });
    }
    return jsonResponse({}, 404);
  });
  const { host, cleanup } = await renderCard();
  try {
    expect(host.textContent).toContain("mai chiave privata o seed phrase");
    expect(host.textContent).toContain("Non attivo");
    await setValue(host.querySelector('[data-testid="admin-crypto-url"]'), saved.payment_url);
    await setValue(host.querySelector('[data-testid="admin-crypto-network"]'), saved.network);
    await setValue(host.querySelector('[data-testid="admin-crypto-currency"]'), saved.currency);
    await setValue(host.querySelector('[data-testid="admin-crypto-address"]'), saved.address);
    await act(async () => { host.querySelector('[data-testid="admin-crypto-enabled"]').click(); });
    await act(async () => { host.querySelector('[data-testid="admin-crypto-save"]').click(); });
    const put = global.fetch.mock.calls.find(([, opts]) => opts?.method === "PUT");
    expect(put[0]).toBe("/api/admin/crypto-payment");
    const body = JSON.parse(put[1].body);
    expect(body).toMatchObject(saved);
    expect(Object.keys(body).sort()).toEqual(
      ["address", "currency", "enabled", "instructions", "network", "payment_url"]);
    expect(host.textContent).toContain("Attivo sul Premium");
  } finally { cleanup(); }
});

test("admin crypto: senza permessi (403) messaggio onesto, niente form", async () => {
  global.fetch = jest.fn(async () => jsonResponse({ detail: "Vietato" }, 403));
  const { host, cleanup } = await renderCard();
  try {
    expect(host.querySelector('[data-testid="admin-crypto-denied"]').textContent)
      .toContain("superadmin e amministratore completo");
    expect(host.querySelector('[data-testid="admin-crypto-save"]')).toBeNull();
  } finally { cleanup(); }
});
