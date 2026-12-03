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



def _dg_icon(canvas: Image.Image, x: int, y: int, size: int) -> None:
    """Icona dell'app: monogramma «dg» bianco (play rosso) su quadrato rosso-magenta."""
    k = 4
    big = size * k
    tile = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    grad = Image.new("RGBA", (big, big))
    gp = grad.load()
    c0, c1, c2 = (255, 61, 79), (229, 9, 20), (168, 18, 127)
    for yy in range(big):
        for xx in range(0, big, 1):
            t = (xx + yy) / (2 * big)
            a, b, u = (c0, c1, t / .55) if t < .55 else (c1, c2, (t - .55) / .45)
            gp[xx, yy] = tuple(int(a[i] + (b[i] - a[i]) * u) for i in range(3)) + (255,)
    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, big - 1, big - 1), radius=int(big * .29), fill=255)
    tile.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(tile)
    m = big * .68 / 64
    o = big * .16

    def P(px, py):
        return (o + px * m, o + py * m)

    def circ(cx, cy, r, **kw):
        d.ellipse((*P(cx - r, cy - r), *P(cx + r, cy + r)), **kw)

    circ(20, 34, 13, fill=WHITE)
    d.rounded_rectangle((*P(27, 10), *P(33, 47)), radius=int(3 * m), fill=WHITE)
    d.polygon([P(15.5, 28.6), P(15.5, 39.4), P(24.5, 34)], fill=RED)
    sw = int(5.5 * m)
    circ(46, 30, 10, outline=WHITE, width=sw)
    d.line([P(56, 22), P(56, 41)], fill=WHITE, width=sw)
    d.arc((*P(37, 30), *P(59, 52)), start=0, end=150, fill=WHITE, width=sw)
    circ(56, 22, 2.75, fill=WHITE)
    canvas.alpha_composite(tile.resize((size, size), Image.LANCZOS), (x, y))


def _wordmark(canvas: Image.Image, x: int, y: int, icon: int, font_size: int) -> None:
    _dg_icon(canvas, x, y, icon)
    draw = ImageDraw.Draw(canvas)
    wf = _font("ExtraBold", font_size)
    ty = y + (icon - font_size) // 2 - int(font_size * .12)
    tx = x + icon + int(icon * .3)
    draw.text((tx, ty), "dove", font=wf, fill=WHITE)
    draw.text((tx + draw.textlength("dove", font=wf), ty), "guardarlo", font=wf, fill=(255, 61, 79))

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
    _wordmark(canvas, 64, foot - 8, 52, 34)
    draw = ImageDraw.Draw(canvas)
    site = "doveguardarlo.eu"
    sf = _font("SemiBold", 28)
    draw.text((W - 64 - draw.textlength(site, font=sf), foot + 5), site, font=sf, fill=DIM)

    out = BytesIO()
    canvas.convert("RGB").save(out, "JPEG", quality=88, optimize=True)
    return out.getvalue()


def render_banner(eyebrow: str, title: str, subtitle: str, items: list, numbered: bool = False) -> bytes:
    """Immagine 1280x720 per benvenuto e regole, nello stile del sito."""
    bw, bh = 1280, 720
    canvas = Image.new("RGBA", (bw, bh), (9, 9, 12, 255))
    glow = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((-260, 300, 620, 1100), fill=(229, 9, 20, 150))
    gd.ellipse((820, -320, 1560, 380), fill=(168, 18, 127, 120))
    canvas.alpha_composite(glow.filter(ImageFilter.GaussianBlur(140)))
    draw = ImageDraw.Draw(canvas)

    # marchio
    _wordmark(canvas, 72, 64, 64, 34)
    draw = ImageDraw.Draw(canvas)

    # testo principale
    y = 190
    ef = _font("ExtraBold", 26)
    ew = int(draw.textlength(eyebrow.upper(), font=ef)) + 40
    draw.rounded_rectangle((72, y, 72 + ew, y + 48), radius=24, fill=RED)
    draw.text((92, y + 9), eyebrow.upper(), font=ef, fill=WHITE)
    y += 76
    tf = _font("ExtraBold", 58)
    for line in _wrap(draw, title, tf, 610, 3):
        draw.text((72, y), line, font=tf, fill=WHITE)
        y += 68
    y += 10
    for line in _wrap(draw, subtitle, _font("SemiBold", 28), 600, 3):
        draw.text((72, y), line, font=_font("SemiBold", 28), fill=SOFT)
        y += 38

    # riquadri a destra
    panel = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
    pd = ImageDraw.Draw(panel)
    rows = items[:6]
    row_h = 74 if len(rows) > 4 else 96
    top = (bh - len(rows) * (row_h + 14)) // 2 + 20
    for i in range(len(rows)):
        cy = top + i * (row_h + 14)
        pd.rounded_rectangle((740, cy, bw - 64, cy + row_h), radius=row_h // 2 if row_h < 80 else 28,
                             fill=(255, 255, 255, 18), outline=(255, 255, 255, 44), width=2)
    canvas.alpha_composite(panel)
    draw = ImageDraw.Draw(canvas)
    item_font = _font("Bold", 24 if len(rows) > 4 else 27)
    for i, text in enumerate(rows):
        cy = top + i * (row_h + 14)
        r = 22
        cx0, cy0 = 740 + 22, cy + row_h // 2 - r
        draw.ellipse((cx0, cy0, cx0 + 2 * r, cy0 + 2 * r), fill=RED if numbered else (255, 255, 255, 255))
        mark = str(i + 1) if numbered else "✓"
        mf = _font("ExtraBold", 24)
        if numbered:
            draw.text((cx0 + r - draw.textlength(mark, font=mf) / 2, cy0 + 7), mark, font=mf, fill=WHITE)
        else:
            draw.line((cx0 + 12, cy0 + 23, cx0 + 19, cy0 + 31, cx0 + 33, cy0 + 14), fill=RED, width=5, joint="curve")
        line = _wrap(draw, text, item_font, bw - 64 - (cx0 + 2 * r + 20) - 20, 1)[0]
        draw.text((cx0 + 2 * r + 18, cy + row_h // 2 - 16), line, font=item_font, fill=WHITE)

    draw.text((72, bh - 74), "doveguardarlo.eu", font=_font("SemiBold", 26), fill=DIM)
    out = BytesIO()
    canvas.convert("RGB").save(out, "JPEG", quality=90, optimize=True)
    return out.getvalue()


def render_post(poster: Image.Image, offers: list, badge: str = "APPENA USCITO") -> bytes:
    """Locandina intera a sinistra (senza tagli né margini) e piattaforme in grande a destra.
    Formato orizzontale: Telegram lo mostra a tutta larghezza, senza bordi sfocati.
    offers: lista di (nome, etichetta, logo o None)."""
    H = 1280
    pw = 853  # locandina 2:3 intera
    W = H  # quadrata: Telegram la mostra grande, a tutta larghezza e senza bordi sfocati
    canvas = Image.new("RGBA", (W, H), (9, 9, 12, 255))
    bg = _cover(poster.convert("RGB"), (W - pw, H)).filter(ImageFilter.GaussianBlur(40))
    bg = Image.blend(bg, Image.new("RGB", bg.size, (9, 9, 12)), 0.82).convert("RGBA")
    canvas.alpha_composite(bg, (pw, 0))
    canvas.alpha_composite(_cover(poster.convert("RGB"), (pw, H)).convert("RGBA"), (0, 0))
    draw = ImageDraw.Draw(canvas)

    x0, right = pw + 36, W - 30
    y = 56
    bf = _font("ExtraBold", 31)
    draw.rounded_rectangle((x0, y, x0 + int(draw.textlength(badge, font=bf)) + 44, y + 60), radius=30, fill=RED)
    draw.text((x0 + 22, y + 11), badge, font=bf, fill=WHITE)
    y += 100
    hf = _font("ExtraBold", 38)
    draw.text((x0, y), "DOVE", font=hf, fill=(255, 61, 79))
    draw.text((x0, y + 44), "GUARDARLO", font=hf, fill=(255, 61, 79))
    y += 112

    rows = offers[:4]
    row_h, gap = 170, 16
    if not rows:
        for line in _wrap(draw, "Piattaforme aggiornate su doveguardarlo.eu", _font("Bold", 44), right - x0, 3):
            draw.text((x0, y), line, font=_font("Bold", 44), fill=WHITE)
            y += 56
    glass = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glass)
    for i in range(len(rows)):
        cy = y + i * (row_h + gap)
        gd.rounded_rectangle((x0 - 12, cy, right, cy + row_h), radius=30, fill=(255, 255, 255, 22), outline=(255, 255, 255, 50), width=2)
    canvas.alpha_composite(glass)
    draw = ImageDraw.Draw(canvas)
    nf, lf = _font("ExtraBold", 38), _font("SemiBold", 27)
    for i, (name, label, logo) in enumerate(rows):
        cy = y + i * (row_h + gap)
        tile = 80
        lx, ly = x0 + 4, cy + (row_h - tile) // 2
        if logo is not None:
            canvas.alpha_composite(_rounded(_cover(logo.convert("RGB"), (tile, tile)), 20), (lx, ly))
        else:
            draw.rounded_rectangle((lx, ly, lx + tile, ly + tile), radius=20, fill=(44, 44, 52))
            ini = (name or "?")[0].upper()
            draw.text((lx + tile / 2 - draw.textlength(ini, font=nf) / 2, ly + 16), ini, font=nf, fill=WHITE)
        draw = ImageDraw.Draw(canvas)
        tx = lx + tile + 18
        maxw = right - 14 - tx
        lines = _wrap(draw, name, nf, maxw, 2)
        labs = _wrap(draw, label, lf, maxw, 3 - len(lines))
        block = len(lines) * 44 + len(labs) * 32 + 4
        ty = cy + (row_h - block) // 2
        for line in lines:
            draw.text((tx, ty), line, font=nf, fill=WHITE)
            ty += 44
        for lab in labs:
            draw.text((tx, ty + 2), lab, font=lf, fill=SOFT)
            ty += 32
    if len(offers) > 4:
        extra = len(offers) - 4
        more = f"+ {extra} {'altra' if extra == 1 else 'altre'} sul sito"
        draw.text((x0, y + 4 * (row_h + gap) + 6), more, font=_font("SemiBold", 26), fill=DIM)
    out = BytesIO()
    canvas.convert("RGB").save(out, "JPEG", quality=90, optimize=True)
    return out.getvalue()
