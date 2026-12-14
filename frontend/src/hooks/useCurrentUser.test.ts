// @ts-nocheck
import { playbackQualityCap } from "./useCurrentUser";

const premium = (plan_name) => ({ role: "user", is_premium: true, premium: { plan_name } });

test("qualità sorgente senza cap per Base, Pro e Unlimited", () => {
  expect(playbackQualityCap(premium("Base · Mensile"))).toBe(0);
  expect(playbackQualityCap(premium("Pro · Mensile"))).toBe(0);
  expect(playbackQualityCap(premium("Unlimited · Mensile"))).toBe(0);
});

test("admin e co-admin esenti dal cap qualità anche senza Premium", () => {
  expect(playbackQualityCap({ role: "admin", is_premium: false })).toBe(0);
  expect(playbackQualityCap({ role: "superadmin", is_premium: false })).toBe(0);
});

test("free, anonimi e Premium scaduto restano a max 720p", () => {
  expect(playbackQualityCap(null)).toBe(720);
  expect(playbackQualityCap({ role: "user", is_premium: false })).toBe(720);
  expect(playbackQualityCap({ role: "user", is_premium: false, premium: { plan_name: "Base · Mensile" } })).toBe(720);
});
