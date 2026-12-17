// @ts-nocheck
import { act } from "react";
import { createRoot } from "react-dom/client";
import fs from "fs";
import path from "path";
import DownloadButton from "./DownloadButton";

const mockOpenAuth = jest.fn();
const mockFetchOptions = jest.fn();
const mockRequestDownload = jest.fn();

jest.mock("src/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: 1, role: "user" } }),
}));
jest.mock("src/store/authModal", () => ({
  useAuthModal: (selector) => selector({ openModal: mockOpenAuth }),
}));
jest.mock("src/utils/premiumAccess", () => ({
  EARLY_LABEL_AFTER: "Novità dopo 24 ore",
  EARLY_LABEL_UNLIMITED: "Novità subito, prime 24 ore solo per te",
  fetchDownloadOptions: (...args) => mockFetchOptions(...args),
  requestDownload: (...args) => mockRequestDownload(...args),
  isEarlyAccessActive: () => false,
  planEntitlements: () => ({
    downloadAllowed: true,
    downloadMaxLabel: "2K",
    earlyAccess: true,
  }),
}));

const OPTIONS = [
  { height: 720, label: "720p", available: true, allowed: true, size_bytes: 900 * 1024 ** 2 },
  { height: 2160, label: "4K UHD MKV", available: true, allowed: false, required_plan: "unlimited_cinema", locked_reason: "Disponibile con Unlimited Cinema" },
  { height: 1440, label: "2K", available: true, allowed: true, size_bytes: 5.4 * 1024 ** 3 },
  { height: 1080, label: "1080p", available: true, allowed: true, size_bytes: 2.1 * 1024 ** 3 },
];

function setViewport(width, height) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
  window.matchMedia = jest.fn((query) => ({
    matches: query.includes("max-width: 700px") && width <= 700,
    media: query,
    onchange: null,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    addListener: jest.fn(),
    removeListener: jest.fn(),
    dispatchEvent: jest.fn(),
  }));
}

async function renderButton(props = {}) {
  const host = document.createElement("div");
  host.style.transform = "translateY(20px)";
  host.style.overflow = "hidden";
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <DownloadButton
        mediaType="movie"
        tmdbId={42}
        title="Film di prova"
        variant="hero"
        {...props}
      />,
    );
  });
  return { host, root };
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  mockFetchOptions.mockReset().mockResolvedValue({ options: OPTIONS });
  mockRequestDownload.mockReset().mockResolvedValue({});
  mockOpenAuth.mockReset();
  document.body.innerHTML = "";
  document.documentElement.className = "";
  Object.defineProperty(document, "fullscreenElement", { configurable: true, value: null });
});

afterEach(() => {
  document.body.innerHTML = "";
  document.documentElement.className = "";
  Object.defineProperty(document, "fullscreenElement", { configurable: true, value: null });
});

test("telefono: menu in portal come foglio sopra bottom nav, qualità in gerarchia", async () => {
  setViewport(390, 844);
  document.documentElement.classList.add("flixit-global-bottom-nav-visible");
  const nav = document.createElement("nav");
  nav.dataset.testid = "global-mobile-bottom-nav";
  document.body.appendChild(nav);

  const { host, root } = await renderButton();
  const button = host.querySelector('[data-testid="detail-download"]');
  expect(button.textContent).toContain("Scarica");
  expect(button.textContent).toContain("Fino a 2K");

  await act(async () => { button.click(); });

  const menu = document.querySelector('[data-testid="download-quality-menu"]');
  expect(menu).not.toBeNull();
  expect(menu.parentElement).toBe(document.body);
  expect(host.contains(menu)).toBe(false);
  expect(menu.classList.contains("is-sheet")).toBe(true);
  expect(menu.dataset.placement).toBe("sheet");
  expect(menu.style.getPropertyValue("--dg-download-sheet-bottom")).toContain("--dg-bottom-nav-clearance");
  expect(document.querySelector('[data-testid="download-quality-backdrop"]')).not.toBeNull();
  expect(button.getAttribute("aria-expanded")).toBe("true");
  expect(button.getAttribute("aria-controls")).toBe(menu.id);

  const heights = [...menu.querySelectorAll('[role="menuitem"]')].map((item) => item.dataset.testid);
  expect(heights).toEqual([
    "download-quality-2160",
    "download-quality-1440",
    "download-quality-1080",
    "download-quality-720",
  ]);
  const best = menu.querySelector('[data-testid="download-quality-1440"]');
  expect(best.classList.contains("is-best")).toBe(true);
  expect(best.textContent).toContain("Migliore per te");
  expect(best.textContent).toContain("Incluso");
  expect(menu.querySelector('[data-testid="download-quality-2160"]').textContent).toContain("Cinema");

  await act(async () => {
    document.querySelector('[data-testid="download-quality-backdrop"]').click();
  });
  expect(document.querySelector('[data-testid="download-quality-menu"]')).toBeNull();
  expect(button.getAttribute("aria-expanded")).toBe("false");

  await act(async () => { root.unmount(); });
});

test("desktop episodio al bordo: popover portal clampato e ribaltato sopra", async () => {
  setViewport(1280, 800);
  const { host, root } = await renderButton({ variant: "episode", mediaType: "tv", season: 2, episode: 3 });
  const button = host.querySelector('[data-testid="episode-download"]');
  button.getBoundingClientRect = () => ({
    left: 1200, right: 1252, top: 700, bottom: 752, width: 52, height: 52, x: 1200, y: 700,
    toJSON: () => {},
  });

  await act(async () => { button.click(); });

  const menu = document.querySelector('[data-testid="download-quality-menu"]');
  expect(menu.parentElement).toBe(document.body);
  expect(menu.classList.contains("is-popover")).toBe(true);
  expect(menu.dataset.placement).toBe("above");
  expect(document.querySelector('[data-testid="download-quality-backdrop"]')).toBeNull();
  expect(Number.parseFloat(menu.style.left)).toBeLessThanOrEqual(1280 - 388 - 12);
  expect(Number.parseFloat(menu.style.left)).toBeGreaterThanOrEqual(12);
  expect(Number.parseFloat(menu.style.top)).toBeGreaterThanOrEqual(12);
  expect(Number.parseFloat(menu.style.top) + Number.parseFloat(menu.style.maxHeight)).toBeLessThanOrEqual(700);

  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  expect(document.querySelector('[data-testid="download-quality-menu"]')).toBeNull();

  await act(async () => { root.unmount(); });
});

test("player fullscreen: portal dentro l'elemento fullscreen, non su body", async () => {
  setViewport(1180, 820);
  const { host, root } = await renderButton({ variant: "player" });
  Object.defineProperty(document, "fullscreenElement", { configurable: true, value: host });
  const button = host.querySelector('[data-testid="player-download"]');
  button.getBoundingClientRect = () => ({
    left: 1030, right: 1074, top: 730, bottom: 774, width: 44, height: 44, x: 1030, y: 730,
    toJSON: () => {},
  });

  await act(async () => { button.click(); });

  const menu = document.querySelector('[data-testid="download-quality-menu"]');
  expect(menu.parentElement).toBe(host);
  expect(menu.dataset.placement).toBe("above");

  await act(async () => { root.unmount(); });
});

test("CSS: touch grandi, safe-area, z-index sopra header/bottom nav, niente oro fuori schema", () => {
  const css = fs.readFileSync(path.join(process.cwd(), "src/components/download-button.css"), "utf8");
  expect(css).toMatch(/\.dg-download--hero\s*\{[^}]*min-height:\s*58px/s);
  expect(css).toMatch(/\.dg-download--episode\s*\{[^}]*width:\s*52px;[^}]*height:\s*52px/s);
  expect(css).toMatch(/\.dg-download--player\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px/s);
  expect(css).toMatch(/\.dg-download-menu\s*\{[^}]*position:\s*fixed;[^}]*z-index:\s*100000/s);
  expect(css).toMatch(/\.dg-download-menu\.is-sheet\s*\{[^}]*safe-area-inset-left[^}]*safe-area-inset-right[^}]*100dvh/s);
  expect(css).toMatch(/@media \(max-width: 700px\)[\s\S]*\.dg-download-option\s*\{[^}]*min-height:\s*74px/);
  expect(css).not.toContain("#f5b301");
  expect(css).not.toContain("linear-gradient(135deg,rgba(229,9,20,.92)");
});

test("desktop scheda Dune: menu ribaltato sopra, altezza esplicita e 720p dentro", async () => {
  setViewport(1440, 900);
  const { host, root } = await renderButton();
  const button = host.querySelector('[data-testid="detail-download"]');
  button.getBoundingClientRect = () => ({ left: 520, right: 760, top: 650, bottom: 708, width: 240, height: 58, x: 520, y: 650, toJSON: () => {} });
  await act(async () => { button.click(); });
  const menu = document.querySelector('[data-testid="download-quality-menu"]');
  expect(menu.parentElement).toBe(document.body);
  expect(menu.dataset.placement).toBe("above");
  expect(Number.parseFloat(menu.style.top)).toBeGreaterThanOrEqual(12);
  expect(Number.parseFloat(menu.style.top) + Number.parseFloat(menu.style.height)).toBeLessThanOrEqual(640);
  expect(menu.style.zIndex).toBe("100000");
  expect(menu.querySelector('[data-testid="download-quality-720"]')).not.toBeNull();
  await act(async () => { root.unmount(); });
});
