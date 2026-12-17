// @ts-nocheck
import { AVATARS, AVATAR_CATEGORIES, avatarById, avatarColor, avatarSrc } from "./avatars";

describe("catalogo avatar profilo", () => {
  it("almeno 44 icone: 8 classiche storiche + 36 o più nuove", () => {
    expect(AVATARS.length).toBeGreaterThanOrEqual(44);
    const ids = AVATARS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const legacy of ["red", "blue", "green", "yellow", "purple", "orange", "pink", "teal"]) {
      expect(ids).toContain(legacy);
      expect(avatarSrc(legacy)).toBe(`/avatars/${legacy}.webp`);
    }
    const nuovi = AVATARS.filter((a) => a.src.endsWith(".svg"));
    expect(nuovi.length).toBeGreaterThanOrEqual(36);
    for (const a of nuovi) expect(a.src).toBe(`/avatars/${a.id}.svg`);
  });

  it("categorie ordinate per il picker, ogni avatar ha etichetta e colore", () => {
    expect(AVATAR_CATEGORIES).toEqual(["Tutti", "Classici", "Animali", "Mare", "Personaggi", "Spazio"]);
    for (const a of AVATARS) {
      expect(a.label.length).toBeGreaterThan(1);
      expect(a.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(AVATAR_CATEGORIES).toContain(a.category);
    }
  });

  it("avatarSrc/ById/Color con valori mancanti o sconosciuti", () => {
    expect(avatarSrc("drago")).toBe("/avatars/drago.svg");
    expect(avatarSrc(null)).toBe("/avatars/default.webp");
    expect(avatarSrc("inesistente")).toBe("/avatars/default.webp");
    expect(avatarById("razzo")?.label).toBe("Razzo");
    expect(avatarById(undefined)).toBeNull();
    expect(avatarColor("unicorno")).toBe("#a21caf");
    expect(avatarColor(null)).toBe("#e50914");
  });
});
