// @ts-nocheck
jest.mock("react-router-dom", () => ({ Link: () => null, useParams: () => ({}) }));
jest.mock("@tanstack/react-query", () => ({ useQuery: () => ({}) }));
jest.mock("src/components/VideoItemWithHover", () => () => null);

import { formatComingDate } from "./PlatformPage";

test("formatComingDate: data italiana leggibile, vuoto se manca", () => {
  expect(formatComingDate("2026-12-20")).toContain("20 dicembre");
  expect(formatComingDate("")).toBe("");
  expect(formatComingDate("non-una-data")).toBe("");
});
