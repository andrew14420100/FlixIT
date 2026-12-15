// @ts-nocheck
import { playbackQuality, playbackQualityCap } from "./useCurrentUser";

const premium = (plan_name) => ({ role: "user", is_premium: true, premium: { plan_name } });

test("tetto qualità per piano: Base 1080p, Pro e Unlimited 4K", () => {
  expect(playbackQualityCap(premium("Base · Mensile"))).toBe(1080);
  expect(playbackQualityCap(premium("Pro · Mensile"))).toBe(2160);
  expect(playbackQualityCap(premium("Unlimited · Mensile"))).toBe(2160);
  expect(playbackQuality(premium("Base · Mensile")).maxLabel).toBe("1080p");
  expect(playbackQuality(premium("Pro · Mensile")).maxLabel).toBe("4K UHD");
});

test("il tetto del server vince sul nome piano", () => {
  const user = { ...premium("Base · Mensile"),
    playback_quality: { tier: "pro", plan_label: "Pro", max_height: 2160, max_label: "4K", exempt: false } };
  expect(playbackQualityCap(user)).toBe(2160);
  const exempt = { role: "user", is_premium: true,
    playback_quality: { tier: "base", plan_label: "Base", max_height: null, max_label: "4K UHD", exempt: true } };
  expect(playbackQualityCap(exempt)).toBe(0);
});

test("admin e co-admin esenti dal cap qualità anche senza Premium", () => {
  expect(playbackQualityCap({ role: "admin", is_premium: false })).toBe(0);
  expect(playbackQualityCap({ role: "superadmin", is_premium: false })).toBe(0);
  expect(playbackQuality({ role: "superadmin" }).maxLabel).toBe("4K UHD");
});

test("free, anonimi e Premium scaduto restano a max 720p", () => {
  expect(playbackQualityCap(null)).toBe(720);
  expect(playbackQualityCap({ role: "user", is_premium: false })).toBe(720);
  expect(playbackQualityCap({ role: "user", is_premium: false, premium: { plan_name: "Base · Mensile" } })).toBe(720);
});
