// @ts-nocheck
import { heroWarmUrls } from "./heroImage";

test("heroWarmUrls anticipa logo ufficiale w500 con copertina titolata o pulita", () => {
  const titled = heroWarmUrls({
    assets: {
      titled_backdrop_path: "/titled.jpg",
      logo_path: "/logo.png",
    },
    detail: { backdrop_path: "/backdrop.jpg" },
  });
  expect(titled.image).toContain("/titled.jpg");
  expect(titled.logo).toBe("https://image.tmdb.org/t/p/w500/logo.png");

  const clean = heroWarmUrls({
    assets: {
      backdrop_path: "/backdrop.jpg",
      logo_url: "https://image.tmdb.org/t/p/original/logo.png",
    },
  });
  expect(clean.image).toContain("/backdrop.jpg");
  expect(clean.logo).toBe("https://image.tmdb.org/t/p/w500/logo.png");
});

test("heroWarmUrls non anticipa logo se admin ha personalizzato il titolo", () => {
  expect(
    heroWarmUrls({
      customTitle: "Titolo personalizzato",
      assets: { backdrop_path: "/backdrop.jpg", logo_path: "/logo.png" },
    }).logo
  ).toBeNull();
});
