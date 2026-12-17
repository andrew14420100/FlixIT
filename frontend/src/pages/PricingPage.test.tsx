// @ts-nocheck
import { act } from "react";
import { createRoot } from "react-dom/client";
import {
  Component as PricingPage,
  christmasPromo, cryptoOption, durationSaveHint, planQualityLabel, priceBreakdown,
} from "./PricingPage";
import { EARLY_LABEL_AFTER, EARLY_LABEL_UNLIMITED } from "src/utils/premiumAccess";

// Jest qui non risolve react-router-dom (vedi TermsPage.test.tsx).
jest.mock("react-router-dom", () => ({
  Link: ({ to, children }) => <a href={to}>{children}</a>,
}));
jest.mock("src/store/authModal", () => ({
  useAuthModal: (selector) => selector({ openModal: jest.fn() }),
}));
jest.mock("src/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: null }),
  userToken: () => "token-di-prova",
  premiumLabel: () => "",
}));
jest.mock("src/components/Logo", () => ({
  Wordmark: () => <span>doveguardarlo</span>,
}));

const HALF = { key: "half", label: "6 mesi", shortLabel: "6 mesi", months: 6 };
const QUARTER = { key: "quarter", label: "3 mesi", shortLabel: "3 mesi", months: 3 };
const YEAR = { key: "year", label: "Annuale", shortLabel: "12 mesi", months: 12 };
const MONTH = { key: "month", label: "Mensile", shortLabel: "1 mese", months: 1 };

const plan = (id, name, price_cents, duration_days, order, extra = {}) => ({
  id, name, price_cents, duration_days, order,
  interval: duration_days === 30 ? "month" : duration_days === 365 ? "year" : "custom",
  ...extra,
});

// Mensili con Sconto Natale (3,99/6,49/9,99 invece di 4,99/7,99/11,99) e
// totali 6 mesi come quelli salvati dall'admin (23,94/38,94/57,54 €).
const ADMIN_PRICED = [
  plan("base-mensile", "Base · Mensile", 399, 30, 10,
    { compare_at_price_cents: 499, promo_label: "Sconto Natale" }),
  plan("pro-mensile", "Pro · Mensile", 649, 30, 20,
    { compare_at_price_cents: 799, promo_label: "Sconto Natale" }),
  plan("unlimited-mensile", "Unlimited · Mensile", 999, 30, 30,
    { compare_at_price_cents: 1199, promo_label: "Sconto Natale" }),
  plan("base-6-mesi", "Base · 6 mesi", 2394, 180, 12),
  plan("pro-6-mesi", "Pro · 6 mesi", 3894, 180, 22),
  plan("unlimited-6-mesi", "Unlimited · 6 mesi", 5754, 180, 32),
];

// Prezzi del catalogo seed backend (backend/premium.py PLAN_CATALOG):
// mensile scontato Natale, durate 3/6/12 invariate.
const SEED_PRICED = [
  plan("base-mensile", "Base · Mensile", 399, 30, 10,
    { compare_at_price_cents: 499, promo_label: "Sconto Natale" }),
  plan("pro-mensile", "Pro · Mensile", 649, 30, 20,
    { compare_at_price_cents: 799, promo_label: "Sconto Natale" }),
  plan("unlimited-mensile", "Unlimited · Mensile", 999, 30, 30,
    { compare_at_price_cents: 1199, promo_label: "Sconto Natale" }),
  plan("base-3-mesi", "Base · 3 mesi", 1299, 90, 11),
  plan("pro-3-mesi", "Pro · 3 mesi", 1999, 90, 21),
  plan("unlimited-3-mesi", "Unlimited · 3 mesi", 3099, 90, 31),
  plan("base-6-mesi", "Base · 6 mesi", 1999, 180, 12),
  plan("pro-6-mesi", "Pro · 6 mesi", 3199, 180, 22),
  plan("unlimited-6-mesi", "Unlimited · 6 mesi", 4799, 180, 32),
  plan("base-annuale", "Base · Annuale", 3999, 365, 13),
  plan("pro-annuale", "Pro · Annuale", 6399, 365, 23),
  plan("unlimited-annuale", "Unlimited · Annuale", 9599, 365, 33),
];

test("Sconto Natale solo mensile: barrato e badge, mai su 3/6/12 mesi", () => {
  const byId = Object.fromEntries(ADMIN_PRICED.map((p) => [p.id, p]));
  expect(christmasPromo(byId["base-mensile"], MONTH))
    .toEqual({ compareAtCents: 499, label: "Sconto Natale" });
  expect(christmasPromo(byId["pro-mensile"], MONTH)?.compareAtCents).toBe(799);
  expect(christmasPromo(byId["unlimited-mensile"], MONTH)?.compareAtCents).toBe(1199);
  expect(christmasPromo(byId["base-6-mesi"], HALF)).toBeNull();
  // Anche con campi promo sporchi su una durata lunga: niente badge.
  expect(christmasPromo(
    { ...byId["base-6-mesi"], compare_at_price_cents: 2994, promo_label: "Sconto Natale" },
    HALF,
  )).toBeNull();
  // Prezzo tornato uguale all'originale: niente barrato.
  expect(christmasPromo({ ...byId["base-mensile"], price_cents: 499 }, MONTH)).toBeNull();
});

test("card 6 mesi ricalcolate sul mensile scontato Natale", () => {
  const byId = Object.fromEntries(ADMIN_PRICED.map((p) => [p.id, p]));
  // Base: 3,99×6=23,94 = totale 23,94 → nessun risparmio vs mensile scontato.
  expect(priceBreakdown(byId["base-6-mesi"], HALF, byId["base-mensile"]).discountPercent).toBe(0);
  // Pro: 6,49×6=38,94 = totale 38,94 → 0%.
  expect(priceBreakdown(byId["pro-6-mesi"], HALF, byId["pro-mensile"]).discountPercent).toBe(0);
  // Unlimited: 9,99×6=59,94 − 57,54 = 2,40 → 4,00% → −4%.
  expect(priceBreakdown(byId["unlimited-6-mesi"], HALF, byId["unlimited-mensile"]).discountPercent).toBe(4);
  // Tab coerente con le card: non più −33% (né −19/−20 del mensile pieno).
  expect(durationSaveHint(ADMIN_PRICED, HALF)).toBe("fino a −4%");
});

test("tab calcolata dai prezzi seed vs mensile scontato", () => {
  // 6 mesi seed: Base 19,99 vs 23,94 → −16%; Pro 31,99 vs 38,94 → −18%;
  // Unlimited 47,99 vs 59,94 → −20%.
  expect(durationSaveHint(SEED_PRICED, HALF)).toBe("−16% / −20%");
  // 12 mesi seed: Base 39,99 vs 47,88 → −16%; Pro 63,99 vs 77,88 → −18%;
  // Unlimited 95,99 vs 119,88 → −20%.
  expect(durationSaveHint(SEED_PRICED, YEAR)).toBe("−16% / −20%");
  // 3 mesi seed invariati costano più di 3 mensili scontati: nessuna
  // percentuale promessa in tab.
  expect(durationSaveHint(SEED_PRICED, QUARTER)).toBe("pagamento unico");
});

test("tab senza prezzi o senza risparmio non promette percentuali", () => {
  expect(durationSaveHint([], HALF)).toBe("pagamento unico");
  expect(durationSaveHint(null, HALF)).toBe("pagamento unico");
  expect(durationSaveHint(ADMIN_PRICED, MONTH)).toBe("nessun vincolo");
});

test("qualità card: 4K sempre maiuscola", () => {
  expect(planQualityLabel("Fino a 4K")).toBe("Qualità fino a 4K");
  expect(planQualityLabel("Fino a 4k")).toBe("Qualità fino a 4K");
  expect(planQualityLabel("Fino a 720p")).toBe("Qualità fino a 720p");
  expect(planQualityLabel("Fino a 1080p")).toBe("Qualità fino a 1080p");
  expect(planQualityLabel("Fino a 4K")).not.toContain("4k");
});

test("diciture novità: Unlimited subito, Base/Pro/free dopo 24 ore", () => {
  expect(EARLY_LABEL_UNLIMITED).toBe("Novità subito, prime 24 ore solo per te");
  expect(EARLY_LABEL_AFTER).toBe("Novità dopo 24 ore");
});

const CRYPTO = {
  enabled: true, payment_url: "https://pay.example.com/crypto/andrea",
  network: "Tron (TRC20)", currency: "USDT",
  address: "TXYZabc1234567890publicAddress", instructions: "Indica il riferimento.",
};

async function renderPricing(crypto) {
  window.matchMedia = window.matchMedia || ((query) => ({
    matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {},
  }));
  global.fetch = jest.fn(async (url) => {
    const path = String(url);
    if (path.includes("/api/public/plans")) {
      return { ok: true, json: async () => ({ items: [...SEED_PRICED, plan("unlimited-cinema-annuale", "Unlimited Cinema · Annuale", 5999, 365, 40, { kind: "addon_unlimited_cinema", interval: "year" }), plan("unlimited-cinema-mensile", "Unlimited Cinema · Mensile", 299, 30, 41, { kind: "addon_unlimited_cinema" })], paypal_enabled: false, crypto }) };
    }
    if (path.includes("/api/payments/crypto/start")) {
      return { ok: true, json: async () => ({
        transaction_id: "tx1", reference: "ABC12345", payment_url: CRYPTO.payment_url,
        amount_cents: 999, status: "pending",
      }) };
    }
    return { ok: true, json: async () => ({ items: [] }) };
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(host);
  await act(async () => { root.render(<PricingPage />); });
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

const visibleCards = (host) => ["base", "pro", "unlimited"].map((key) => {
  const card = host.querySelector(`[data-testid="premium-plan-${key}"]`);
  expect(card).not.toBeNull();
  // Regressione bug: niente data-reveal sulle card (il reveal aggiungeva
  // .is-in fuori da React e la selezione lo cancellava -> opacity 0).
  expect(card.hasAttribute("data-reveal")).toBe(false);
  return card;
});

test("regressione: selezionando Unlimited/Base/Pro e cambiando durata le 3 card restano visibili", async () => {
  const { host, cleanup } = await renderPricing({ enabled: false });
  try {
    visibleCards(host);
    // Simula il reveal già avvenuto sulle card, come in pagina vera.
    visibleCards(host).forEach((c) => c.classList.add("is-in"));

    await act(async () => { host.querySelector('[data-testid="premium-select-unlimited"]').click(); });
    let cards = visibleCards(host);
    expect(cards[2].className).toContain("is-active");
    expect(cards[1].className).not.toContain("is-active");
    expect(host.textContent).toContain("Unlimited · Mensile");
    expect(host.querySelector('[data-testid="premium-price-unlimited"]').textContent).toContain("9,99");

    await act(async () => { host.querySelector('[data-testid="premium-select-base"]').click(); });
    cards = visibleCards(host);
    expect(cards[0].className).toContain("is-active");
    expect(host.textContent).toContain("Base · Mensile");

    await act(async () => { host.querySelector('[data-testid="premium-duration-year"]').click(); });
    cards = visibleCards(host);
    expect(cards[0].className).toContain("is-active");
    expect(host.textContent).toContain("Base · Annuale");
    expect(host.querySelector('[data-testid="premium-price-base"]').textContent).toContain("3,33");

    await act(async () => { host.querySelector('[data-testid="premium-select-pro"]').click(); });
    cards = visibleCards(host);
    expect(cards[1].className).toContain("is-active");
    expect(host.textContent).toContain("Pro · Annuale");
    // Crypto disattivata: nessuna opzione promessa.
    expect(host.querySelector('[data-testid="premium-crypto-toggle"]')).toBeNull();
  } finally { cleanup(); }
});

test("cryptoOption: legacy con link https, Solana USDC anche senza link", () => {
  expect(cryptoOption(null)).toBeNull();
  expect(cryptoOption({ enabled: false })).toBeNull();
  expect(cryptoOption({ ...CRYPTO, payment_url: "http://pay.example.com" })).toBeNull();
  expect(cryptoOption(CRYPTO)?.currency).toBe("USDT");
  expect(cryptoOption({ enabled: true, payment_url: "", network: "Solana", currency: "USDC", address: "11111111111111111111111111111111", cluster: "devnet", mode: "solana_pay" })?.mode).toBe("solana_pay");
});

test("checkout crypto: importo piano/durata, rete/valuta/indirizzo e link admin", async () => {
  const { host, cleanup } = await renderPricing(CRYPTO);
  try {
    await act(async () => { host.querySelector('[data-testid="premium-select-unlimited"]').click(); });
    const toggle = host.querySelector('[data-testid="premium-crypto-toggle"]');
    expect(toggle.textContent).toContain("9,99");
    await act(async () => { toggle.click(); });
    const panel = host.querySelector('[data-testid="premium-crypto-panel"]');
    expect(panel.textContent).toContain("Unlimited · Mensile");
    expect(panel.textContent).toContain("USDT");
    expect(panel.textContent).toContain("Tron (TRC20)");
    expect(host.querySelector('[data-testid="premium-crypto-address"]').textContent)
      .toBe(CRYPTO.address);
    await act(async () => { host.querySelector('[data-testid="premium-crypto-start"]').click(); });
    const link = host.querySelector('[data-testid="premium-crypto-pay-link"]');
    expect(link.getAttribute("href")).toBe(CRYPTO.payment_url);
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(host.querySelector('[data-testid="premium-crypto-reference"]').textContent)
      .toContain("ABC12345");
    const startCall = global.fetch.mock.calls.find(([url]) => String(url).includes("/api/payments/crypto/start"));
    expect(JSON.parse(startCall[1].body)).toMatchObject({ plan_id: "unlimited-mensile" });
    expect(JSON.parse(startCall[1].body).idempotency_key).toContain("unlimited-mensile-");
    // Cambiando piano il riferimento precedente sparisce.
    await act(async () => { host.querySelector('[data-testid="premium-select-base"]').click(); });
    expect(host.querySelector('[data-testid="premium-crypto-reference"]')).toBeNull();
    expect(host.querySelector('[data-testid="premium-crypto-panel"]').textContent)
      .toContain("Base · Mensile");
  } finally { cleanup(); }
});

test("Unlimited Cinema visibile ma bloccata senza Unlimited attivo", async () => {
  const { host, cleanup } = await renderPricing({ enabled: false });
  try {
    const addon = host.querySelector('[data-testid="premium-addon-cinema"]');
    expect(addon.textContent).toContain("4K UHD MKV originale");
    expect(addon.textContent).toContain("59,99");
    expect(addon.textContent).toContain("Annuale");
    expect(addon.textContent).toContain("12 mesi");
    expect(addon.textContent).not.toContain("2,99");
    expect(host.querySelector('[data-testid="premium-select-addon-cinema"]').disabled).toBe(true);
    expect(host.textContent).toContain("Download fino a 2K");
  } finally { cleanup(); }
});
