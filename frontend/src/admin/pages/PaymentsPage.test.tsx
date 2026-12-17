// @ts-nocheck
import { act } from "react";
import { createRoot } from "react-dom/client";
import { CryptoSettingsCard } from "./PaymentsPage";
import CryptoPage from "./CryptoPage";
import fs from "fs";
import path from "path";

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
      ["address", "cluster", "currency", "enabled", "instructions", "network", "payment_url"]);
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


test("sezione Criptovalute: card impostazioni + solo richieste crypto", async () => {
  global.fetch = jest.fn(async (url) => {
    if (String(url) === "/api/admin/crypto-payment") {
      return jsonResponse({ enabled: true, payment_url: "https://pay.example.com/c", network: "Tron (TRC20)", currency: "USDT", address: "Tpublic", instructions: "" });
    }
    if (String(url).startsWith("/api/admin/payments")) {
      return jsonResponse({
        items: [
          { id: "tx-crypto-1", provider: "crypto", crypto_currency: "USDT", status: "pending", amount_cents: 999, currency: "eur", plan_name: "Unlimited", user_email: "a@example.com", created_at: "2026-12-17T00:00:00Z" },
          { id: "tx-stripe-1", provider: "stripe", status: "paid", amount_cents: 499, currency: "eur", plan_name: "Base", user_email: "b@example.com", created_at: "2026-12-17T00:00:00Z" },
        ],
        stats: {},
      });
    }
    return jsonResponse({}, 404);
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(host);
  try {
    await act(async () => { root.render(<CryptoPage />); });
    await act(async () => { await new Promise((r) => setTimeout(r, 350)); });
    expect(host.querySelector('[data-testid="admin-crypto-page"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="admin-crypto-settings"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="payment-row-tx-crypto-1"]')).toBeTruthy();
    // La transazione Stripe non finisce nella sezione crypto.
    expect(host.querySelector('[data-testid="payment-row-tx-stripe-1"]')).toBeNull();
    expect(host.querySelector('[data-testid="crypto-stat-pending"]').textContent).toContain("1");
  } finally {
    act(() => root.unmount());
    host.remove();
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("rotte admin: payments/crypto vere, sezioni tolte reindirizzano", () => {
  const routes = fs.readFileSync(path.join(process.cwd(), "src/routes/index.tsx"), "utf8");
  expect(routes).toContain('{ path: "payments", lazy: adminPage("PaymentsPage") }');
  expect(routes).toContain('{ path: "crypto", lazy: adminPage("CryptoPage") }');
  for (const removed of ["sections", "menu", "premium-pages"]) {
    expect(routes).toContain(`{ path: "${removed}", element: <Navigate to=".." replace relative="path" /> }`);
  }
});
