// @ts-nocheck
import {
  formatAvailableAt, isEarlyAccessActive, isSafeDownloadPath,
  planEntitlements, requestDownload,
} from "./premiumAccess";

const premium = (plan_name) => ({ role: "user", is_premium: true, premium: { plan_name } });

test("diritti per piano: download e accesso anticipato", () => {
  expect(planEntitlements(null).downloadAllowed).toBe(false);
  expect(planEntitlements(premium("Base · Mensile"))).toMatchObject({
    tier: "base", downloadAllowed: false, earlyAccess: false,
  });
  expect(planEntitlements(premium("Pro · Mensile"))).toMatchObject({
    tier: "pro", downloadAllowed: true, downloadMaxHeight: 1080,
    downloadMaxLabel: "1080p", earlyAccess: false,
  });
  expect(planEntitlements(premium("Unlimited · Mensile"))).toMatchObject({
    tier: "unlimited", downloadAllowed: true, downloadMaxHeight: 1440,
    downloadMaxLabel: "2K", earlyAccess: true,
  });
});

test("admin uguale superadmin: nessuna restrizione", () => {
  for (const role of ["admin", "superadmin"]) {
    expect(planEntitlements({ role, is_premium: false })).toMatchObject({
      exempt: true, downloadAllowed: true, downloadMaxLabel: "4K UHD MKV",
      earlyAccess: true,
    });
  }
});

test("gli entitlements del server vincono sulla riserva locale", () => {
  const user = {
    ...premium("Base · Mensile"),
    entitlements: {
      tier: "unlimited", plan_label: "Unlimited", exempt: false,
      download: { allowed: true, max_height: 2160, max_label: "4K UHD MKV" },
      early_access: true,
    },
  };
  expect(planEntitlements(user).tier).toBe("unlimited");
  expect(planEntitlements(user).earlyAccess).toBe(true);
});

test("accesso anticipato attivo solo fino alla scadenza", () => {
  const now = Date.parse("2026-12-15T23:00:00+01:00");
  expect(isEarlyAccessActive("2026-12-16T22:00:00+01:00", now)).toBe(true);
  expect(isEarlyAccessActive("2026-12-15T22:00:00+01:00", now)).toBe(false);
  expect(isEarlyAccessActive(null, now)).toBe(false);
  const localNow = new Date(2026, 11, 15, 23, 0).getTime();
  const localUntil = new Date(2026, 11, 16, 21, 30).toISOString();
  expect(formatAvailableAt(localUntil, localNow)).toBe("domani alle 21:30");
});

test("solo il percorso backend firmato è un download valido", () => {
  expect(isSafeDownloadPath("/api/premium/download/file/abc.def-123_~")).toBe(true);
  // Mai link diretti Bunny/HLS da mostrare o copiare.
  expect(isSafeDownloadPath("https://vz-demo.b-cdn.net/x/play_1080p.mp4")).toBe(false);
  expect(isSafeDownloadPath("https://vz-demo.b-cdn.net/x/playlist.m3u8")).toBe(false);
  expect(isSafeDownloadPath("/api/premium/download/file/x?y=1")).toBe(false);
  expect(isSafeDownloadPath(null)).toBe(false);
});

test("requestDownload clicca il percorso backend senza nuova scheda", async () => {
  const clicks = [];
  const originalCreate = document.createElement.bind(document);
  jest.spyOn(document, "createElement").mockImplementation((tag) => {
    const el = originalCreate(tag);
    if (tag === "a") el.click = () => clicks.push(el);
    return el;
  });
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({
      download_url: "/api/premium/download/file/token-monouso",
      filename: "Film 1080p.mp4", quality_label: "1080p", height: 1080,
      kind: "mp4", size_bytes: 123,
    }),
  }));
  try {
    const result = await requestDownload({ mediaType: "movie", tmdbId: 123 });
    expect(clicks).toHaveLength(1);
    expect(clicks[0].getAttribute("href")).toBe("/api/premium/download/file/token-monouso");
    expect(clicks[0].download).toBe("Film 1080p.mp4");
    expect(clicks[0].target).toBe("");
    // Il token non viene restituito al chiamante: niente da mostrare/copiare.
    expect(result).not.toHaveProperty("download_url");
    expect(result.quality_label).toBe("1080p");
  } finally {
    jest.restoreAllMocks();
  }
});

test("requestDownload rifiuta un URL diretto Bunny/HLS dal backend", async () => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({
      url: "https://vz-demo.b-cdn.net/x/playlist.m3u8",
      download_url: "https://vz-demo.b-cdn.net/x/playlist.m3u8",
    }),
  }));
  await expect(requestDownload({ mediaType: "movie", tmdbId: 123 }))
    .rejects.toThrow(/Download non disponibile/);
});

test("Unlimited Cinema sblocca 4K UHD MKV solo sopra Unlimited", () => {
  const cinema = { ...premium("Unlimited · Mensile"), unlimited_cinema: { active: true } };
  expect(planEntitlements(cinema)).toMatchObject({ downloadMaxHeight: 2160, downloadMaxLabel: "4K UHD MKV" });
});
