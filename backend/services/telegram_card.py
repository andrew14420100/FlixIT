"""
Immagine dei post Telegram: locandina, titolo e piattaforme con i loghi ufficiali
(quelli forniti da TMDB per le offerte italiane), nello stile di doveguardarlo.
"""
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONTS = Path(__file__).resolve().parent.parent / "assets" / "fonts"
W, H = 1080, 1350
RED = (229, 9, 20)
WHITE = (255, 255, 255)
SOFT = (200, 200, 208)
DIM = (150, 150, 160)


def _font(weight: str, size: int):
    try:
        return ImageFont.truetype(str(FONTS / f"Inter-{weight}.otf"), size)
    except Exception:
        return ImageFont.load_default()


def _rounded(img: Image.Image, radius: int) -> Image.Image:
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, img.size[0], img.size[1]), radius=radius, fill=255)
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img.convert("RGBA"), (0, 0), mask)
    return out


def _cover(img: Image.Image, size) -> Image.Image:
    w, h = size
    ratio = max(w / img.width, h / img.height)
    resized = img.resize((int(img.width * ratio) + 1, int(img.height * ratio) + 1), Image.LANCZOS)
    left = (resized.width - w) // 2
    top = (resized.height - h) // 2
    return resized.crop((left, top, left + w, top + h))


def _wrap(draw, text: str, font, width: int, max_lines: int):
    words, lines, line = (text or "").split(), [], ""
    for word in words:
        test = (line + " " + word).strip()
        if draw.textlength(test, font=font) <= width:
            line = test
        else:
            if line:
                lines.append(line)
            line = word
    if line:
        lines.append(line)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        last = lines[-1]
        while last and draw.textlength(last + "…", font=font) > width:
            last = last[:-1]
        lines[-1] = last.rstrip() + "…"
    return lines


def render_card(poster: Image.Image, title: str, meta: str, offers: list, logos: dict, vote: float = 0.0,
                badge: str = "NUOVO SU DOVEGUARDARLO") -> bytes:
    """offers: [(nome, etichetta)], logos: {nome: Image}."""
    poster = poster.convert("RGB")
    canvas = _cover(poster, (W, H)).filter(ImageFilter.GaussianBlur(38))
    canvas = Image.blend(canvas, Image.new("RGB", (W, H), (9, 9, 12)), 0.72).convert("RGBA")
    shade = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shade)
    for y in range(H):  # bagliore rosso in basso, come sul sito
        alpha = int(max(0, (y - H * 0.55) / (H * 0.45)) * 70)
        sd.line([(0, y), (W, y)], fill=(229, 9, 20, alpha // 3))
    canvas.alpha_composite(shade)
    draw = ImageDraw.Draw(canvas)

    # Locandina
    pw, ph = 420, 630
    card = _rounded(_cover(poster, (pw, ph)), 28)
    glow = Image.new("RGBA", (pw + 60, ph + 60), (0, 0, 0, 0))
    ImageDraw.Draw(glow).rounded_rectangle((30, 40, pw + 30, ph + 40), radius=30, fill=(0, 0, 0, 170))
    canvas.alpha_composite(glow.filter(ImageFilter.GaussianBlur(18)), (34, 54))
    canvas.alpha_composite(card, (64, 72))

    # Testi a destra
    x, y, tw = 524, 84, W - 524 - 60
    badge_font = _font("ExtraBold", 24)
    bw = int(draw.textlength(badge, font=badge_font)) + 36
    draw.rounded_rectangle((x, y, x + bw, y + 46), radius=23, fill=RED)
    draw.text((x + 18, y + 9), badge, font=badge_font, fill=WHITE)
    y += 78
    title_font = _font("ExtraBold", 62)
    for line in _wrap(draw, title.upper(), title_font, tw, 4):
        draw.text((x, y), line, font=title_font, fill=WHITE)
        y += 70
    y += 14
    meta_font = _font("SemiBold", 30)
    for line in _wrap(draw, meta, meta_font, tw, 3):
        draw.text((x, y), line, font=meta_font, fill=SOFT)
        y += 40
    if vote >= 1:
        y += 10
        vote_font = _font("Bold", 34)
        star = f"★ {vote:.1f}".replace(".", ",")
        draw.text((x, y), star, font=vote_font, fill=(255, 200, 60))
        draw.text((x + draw.textlength(star, font=vote_font) + 8, y + 6), "/10", font=_font("SemiBold", 26), fill=DIM)

    # Dove guardarlo, con i loghi ufficiali
    top = 72 + ph + 62
    draw.text((64, top), "DOVE GUARDARLO IN ITALIA", font=_font("ExtraBold", 28), fill=(255, 107, 120))
    top += 54
    rows = offers[:4]
    if not rows:
        draw.text((64, top), "Piattaforme aggiornate su doveguardarlo.eu", font=_font("SemiBold", 32), fill=SOFT)
    col_w = (W - 64 * 2 - 24) // 2
    box_h, gap = 128, 20
    # Riquadri di vetro semitrasparenti su un livello a parte (così si fondono con lo sfondo)
    glass = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glass)
    for index in range(len(rows)):
        cx = 64 + (index % 2) * (col_w + 24)
        cy = top + (index // 2) * (box_h + gap)
        gd.rounded_rectangle((cx, cy, cx + col_w, cy + box_h), radius=30, fill=(255, 255, 255, 20), outline=(255, 255, 255, 46), width=2)
    canvas.alpha_composite(glass)
    draw = ImageDraw.Draw(canvas)
    for index, (name, label) in enumerate(rows):
        cx = 64 + (index % 2) * (col_w + 24)
        cy = top + (index // 2) * (box_h + gap)
        logo = logos.get(name)
        if logo is not None:
            canvas.alpha_composite(_rounded(_cover(logo.convert("RGB"), (92, 92)), 22), (cx + 18, cy + 18))
        else:
            draw.rounded_rectangle((cx + 18, cy + 18, cx + 110, cy + 110), radius=22, fill=(40, 40, 46))
            draw.text((cx + 46, cy + 38), (name or "?")[:1], font=_font("ExtraBold", 42), fill=WHITE)
        name_font = _font("Bold", 31)
        name_line = _wrap(draw, name, name_font, col_w - 150, 1)[0] if name else ""
        draw.text((cx + 130, cy + 26), name_line, font=name_font, fill=WHITE)
        label_line = _wrap(draw, label, _font("SemiBold", 23), col_w - 150, 1)[0]
        draw.text((cx + 130, cy + 70), label_line, font=_font("SemiBold", 23), fill=SOFT)

    # Firma
    foot = H - 70
    draw.text((64, foot), "dove", font=_font("ExtraBold", 34), fill=WHITE)
    dx = 64 + draw.textlength("dove", font=_font("ExtraBold", 34))
    draw.text((dx, foot), "guardarlo", font=_font("ExtraBold", 34), fill=(255, 61, 79))
    site = "doveguardarlo.eu"
    sf = _font("SemiBold", 28)
    draw.text((W - 64 - draw.textlength(site, font=sf), foot + 5), site, font=sf, fill=DIM)

    out = BytesIO()
    canvas.convert("RGB").save(out, "JPEG", quality=88, optimize=True)
    return out.getvalue()
