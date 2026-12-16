#!/usr/bin/env python3
"""Genera gli avatar profilo originali del sito (SVG piatti, nessun asset esterno).

Uso: python3 scripts/generate_profile_avatars.py
Scrive frontend/public/avatars/<id>.svg e stampa il manifest JSON da
allineare con frontend/src/config/avatars.ts e backend/services/profile.py.
"""
import json, math, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "frontend", "public", "avatars")

# id, label, categoria, bg1, bg2, faccia, accento, orecchie, occhi, bocca, accessorio, pattern, extra
SPECS = [
 ("gufo","Gufo","Animali","#312e81","#1e1b4b","#8b5e3c","#f5c518","tuft","big","beak","glasses","stars","belly"),
 ("coniglio","Coniglio","Animali","#fbcfe8","#f472b6","#ffffff","#f9a8d4","long","dot","cat","bow","dots","blush"),
 ("orso","Orso","Animali","#78350f","#451a03","#b07d4f","#e8c39e","round","dot","snout","none","dots","snout"),
 ("rana","Rana","Animali","#14532d","#052e16","#4ade80","#bbf7d0","frog","big","smile","none","bubbles","blush"),
 ("pinguino","Pinguino","Animali","#0c4a6e","#082f49","#1f2937","#ffffff","none","dot","beak","scarf","dots","belly"),
 ("leone","Leone","Animali","#f59e0b","#b45309","#fbbf24","#92400e","mane","dot","snout","none","rays","snout"),
 ("tigre","Tigre","Animali","#7c2d12","#431407","#fb923c","#fff7ed","pointy","dot","cat","none","stripes","stripes-face"),
 ("koala","Koala","Animali","#475569","#1e293b","#cbd5e1","#f1f5f9","fluffy","sleepy","nose-big","none","dots","belly"),
 ("scimmia","Scimmia","Animali","#365314","#1a2e05","#a16207","#fde68a","side","happy","smile","cap","dots","snout"),
 ("cane","Cane","Animali","#1d4ed8","#172554","#d6a35c","#fff7ed","floppy","dot","snout","bandana","dots","snout"),
 ("maialino","Maialino","Animali","#fda4af","#fb7185","#fbcfe8","#f472b6","pointy","happy","pig","bow","dots","blush"),
 ("elefante","Elefante","Animali","#6366f1","#312e81","#a5b4fc","#e0e7ff","big-side","dot","trunk","none","stars","belly"),
 ("giraffa","Giraffa","Animali","#fde68a","#f59e0b","#fcd34d","#b45309","ossicones","dot","snout","none","dots","spots"),
 ("zebra","Zebra","Animali","#27272a","#09090b","#fafafa","#18181b","pointy","dot","snout","none","stripes","stripes-face"),
 ("bradipo","Bradipo","Animali","#134e4a","#042f2e","#a8a29e","#e7e5e4","none","sleepy","smile","none","dots","mask-soft"),
 ("procione","Procione","Animali","#111827","#030712","#9ca3af","#f9fafb","pointy","dot","cat","none","stars","mask"),
 ("polpo","Polpo","Mare","#701a75","#3b0764","#e879f9","#fae8ff","tentacles","big","smile","bow","bubbles","blush"),
 ("balena","Balena","Mare","#0369a1","#082f49","#38bdf8","#e0f2fe","spout","happy","smile","none","bubbles","belly"),
 ("tartaruga","Tartaruga","Mare","#065f46","#022c22","#34d399","#a7f3d0","shell","dot","smile","none","bubbles","blush"),
 ("squalo","Squalo","Mare","#155e75","#083344","#94a3b8","#f8fafc","fin","dot","fangs","none","bubbles","belly"),
 ("granchio","Granchio","Mare","#991b1b","#450a0a","#f87171","#fee2e2","claws","big","smile","none","bubbles","blush"),
 ("medusa","Medusa","Mare","#155e75","#164e63","#67e8f9","#ecfeff","tentacles","sleepy","smile","starclip","bubbles","blush"),
 ("cavalluccio","Cavalluccio","Mare","#a16207","#713f12","#facc15","#fef9c3","seahorse","dot","snout","none","bubbles","belly"),
 ("foca","Foca","Mare","#334155","#0f172a","#e2e8f0","#ffffff","none","big","cat","scarf","dots","whiskers"),
 ("drago","Drago","Personaggi","#7f1d1d","#450a0a","#22c55e","#fef08a","horns","dot","fangs","none","stars","belly"),
 ("unicorno","Unicorno","Personaggi","#a21caf","#701a75","#ffffff","#f0abfc","unicorn","happy","cat","starclip","stars","blush"),
 ("fantasma","Fantasma","Personaggi","#1e293b","#020617","#f8fafc","#cbd5e1","ghost","big","open","bow","stars","blush"),
 ("dinosauro","Dinosauro","Personaggi","#166534","#052e16","#86efac","#fef9c3","spikes","dot","fangs","none","dots","belly"),
 ("mago","Mago","Personaggi","#4c1d95","#2e1065","#fcd9b8","#f5c518","none","wink","smile","wizard","stars","beard"),
 ("supereroe","Supereroe","Personaggi","#b91c1c","#450a0a","#fcd9b8","#1d4ed8","none","dot","smile","mask","rays","none"),
 ("pirata","Pirata","Personaggi","#0f766e","#042f2e","#fcd9b8","#111827","none","wink","smile","pirate","stripes","beard"),
 ("robot-oro","Robot d'oro","Personaggi","#713f12","#422006","#fbbf24","#111827","antenna","robot","flat","headphones","grid","none"),
 ("marziano","Marziano","Spazio","#052e16","#022c22","#4ade80","#dcfce7","antenna2","big","smile","none","stars","blush"),
 ("cosmonauta","Cosmonauta","Spazio","#1e3a8a","#0b1120","#fcd9b8","#f8fafc","helmet","dot","smile","none","stars","none"),
 ("pianeta","Pianeta","Spazio","#581c87","#2e1065","#c084fc","#f5c518","ring","happy","smile","none","stars","stripes-face"),
 ("stella","Stella","Spazio","#172554","#020617","#fde047","#f59e0b","star","happy","open","none","stars","blush"),
 ("luna","Luna","Spazio","#111827","#030712","#e5e7eb","#f5c518","moon","sleepy","smile","starclip","stars","blush"),
 ("sole","Sole","Spazio","#0369a1","#0c4a6e","#fde047","#fb923c","sunrays","happy","open","sunglasses","rays","blush"),
 ("cometa","Cometa","Spazio","#164e63","#082f49","#a5f3fc","#ffffff","comet","wink","smile","none","stars","blush"),
 ("razzo","Razzo","Spazio","#7f1d1d","#1c1917","#f8fafc","#e50914","rocket","dot","open","none","stars","none"),
]

def pattern(kind, accent):
    if kind == "dots":
        pts = [(28,36),(64,20),(196,30),(216,78),(24,150),(212,168),(52,214),(188,216),(120,18)]
        return "".join(f'<circle cx="{x}" cy="{y}" r="5" fill="#ffffff" opacity="0.16"/>' for x,y in pts)
    if kind == "stars":
        pts = [(34,40,7),(200,34,9),(218,120,6),(26,128,6),(58,206,7),(196,204,8),(120,22,5)]
        out=""
        for x,y,r in pts:
            out += f'<path d="M{x} {y-r} L{x+r*0.28} {y-r*0.28} L{x+r} {y} L{x+r*0.28} {y+r*0.28} L{x} {y+r} L{x-r*0.28} {y+r*0.28} L{x-r} {y} L{x-r*0.28} {y-r*0.28} Z" fill="#ffffff" opacity="0.5"/>'
        return out
    if kind == "bubbles":
        pts = [(34,52,10),(58,28,6),(202,44,8),(216,96,5),(26,110,6),(196,196,10),(52,208,7)]
        return "".join(f'<circle cx="{x}" cy="{y}" r="{r}" fill="none" stroke="#ffffff" stroke-width="3" opacity="0.35"/>' for x,y,r in pts)
    if kind == "rays":
        out=""
        for a in range(0,360,30):
            x1=120+86*math.cos(math.radians(a)); y1=120+86*math.sin(math.radians(a))
            x2=120+150*math.cos(math.radians(a)); y2=120+150*math.sin(math.radians(a))
            out+=f'<line x1="{x1:.0f}" y1="{y1:.0f}" x2="{x2:.0f}" y2="{y2:.0f}" stroke="#ffffff" stroke-width="10" opacity="0.10"/>'
        return out
    if kind == "stripes":
        return "".join(f'<rect x="{x}" y="-20" width="18" height="300" fill="#ffffff" opacity="0.07" transform="rotate(24 120 120)"/>' for x in range(-40,300,52))
    if kind == "grid":
        return "".join(f'<path d="M{x} 0 V240 M0 {x} H240" stroke="#ffffff" stroke-width="2" opacity="0.10"/>' for x in range(0,241,40))
    return ""

def ears(kind, face, accent):
    m = {
     "round": f'<circle cx="62" cy="66" r="26" fill="{face}"/><circle cx="178" cy="66" r="26" fill="{face}"/><circle cx="62" cy="66" r="13" fill="{accent}"/><circle cx="178" cy="66" r="13" fill="{accent}"/>',
     "fluffy": f'<circle cx="52" cy="96" r="30" fill="{face}"/><circle cx="188" cy="96" r="30" fill="{face}"/><circle cx="52" cy="96" r="16" fill="{accent}"/><circle cx="188" cy="96" r="16" fill="{accent}"/>',
     "big-side": f'<ellipse cx="44" cy="122" rx="30" ry="44" fill="{face}"/><ellipse cx="196" cy="122" rx="30" ry="44" fill="{face}"/><ellipse cx="46" cy="122" rx="16" ry="30" fill="{accent}" opacity="0.55"/><ellipse cx="194" cy="122" rx="16" ry="30" fill="{accent}" opacity="0.55"/>',
     "side": f'<circle cx="46" cy="116" r="22" fill="{face}"/><circle cx="194" cy="116" r="22" fill="{face}"/><circle cx="46" cy="116" r="10" fill="{accent}"/><circle cx="194" cy="116" r="10" fill="{accent}"/>',
     "pointy": f'<path d="M58 84 L66 34 L102 62 Z" fill="{face}"/><path d="M182 84 L174 34 L138 62 Z" fill="{face}"/><path d="M68 74 L72 50 L90 64 Z" fill="{accent}"/><path d="M172 74 L168 50 L150 64 Z" fill="{accent}"/>',
     "long": f'<ellipse cx="82" cy="42" rx="17" ry="42" fill="{face}" transform="rotate(-10 82 42)"/><ellipse cx="158" cy="42" rx="17" ry="42" fill="{face}" transform="rotate(10 158 42)"/><ellipse cx="82" cy="46" rx="8" ry="28" fill="{accent}" transform="rotate(-10 82 46)"/><ellipse cx="158" cy="46" rx="8" ry="28" fill="{accent}" transform="rotate(10 158 46)"/>',
     "floppy": f'<ellipse cx="52" cy="112" rx="20" ry="46" fill="{accent}"/><ellipse cx="188" cy="112" rx="20" ry="46" fill="{accent}"/>',
     "tuft": f'<path d="M58 74 L50 34 L92 54 Z" fill="{face}"/><path d="M182 74 L190 34 L148 54 Z" fill="{face}"/>',
     "horns": f'<path d="M66 70 Q40 44 52 22 Q78 34 84 58 Z" fill="{accent}"/><path d="M174 70 Q200 44 188 22 Q162 34 156 58 Z" fill="{accent}"/>',
     "ossicones": f'<line x1="86" y1="58" x2="78" y2="30" stroke="{face}" stroke-width="12" stroke-linecap="round"/><line x1="154" y1="58" x2="162" y2="30" stroke="{face}" stroke-width="12" stroke-linecap="round"/><circle cx="78" cy="28" r="12" fill="{accent}"/><circle cx="162" cy="28" r="12" fill="{accent}"/>',
     "antenna": f'<line x1="120" y1="52" x2="120" y2="26" stroke="{accent}" stroke-width="7" stroke-linecap="round"/><circle cx="120" cy="20" r="11" fill="#e50914"/>',
     "antenna2": f'<path d="M92 58 Q78 30 62 26" fill="none" stroke="{face}" stroke-width="8" stroke-linecap="round"/><path d="M148 58 Q162 30 178 26" fill="none" stroke="{face}" stroke-width="8" stroke-linecap="round"/><circle cx="60" cy="26" r="10" fill="{accent}"/><circle cx="180" cy="26" r="10" fill="{accent}"/>',
     "frog": f'<circle cx="80" cy="58" r="24" fill="{face}"/><circle cx="160" cy="58" r="24" fill="{face}"/>',
     "mane": "".join(f'<circle cx="{120+74*math.cos(math.radians(a)):.0f}" cy="{122+74*math.sin(math.radians(a)):.0f}" r="30" fill="{accent}"/>' for a in range(0,360,30)),
     "fin": f'<path d="M120 52 L146 16 L150 54 Z" fill="{face}"/>',
     "claws": f'<circle cx="38" cy="150" r="24" fill="{face}"/><circle cx="202" cy="150" r="24" fill="{face}"/><path d="M38 128 L38 150 M202 128 L202 150" stroke="{accent}" stroke-width="6"/>',
     "spout": f'<path d="M120 52 Q108 26 88 22 M120 52 Q120 22 120 14 M120 52 Q132 26 152 22" fill="none" stroke="{accent}" stroke-width="7" stroke-linecap="round"/>',
     "shell": f'<path d="M34 196 A96 96 0 0 1 206 196 Z" fill="{accent}" opacity="0.9"/><circle cx="84" cy="150" r="20" fill="#00000018"/><circle cx="150" cy="132" r="24" fill="#00000018"/><circle cx="128" cy="182" r="18" fill="#00000018"/>',
     "seahorse": f'<path d="M96 56 Q120 18 150 40 Q128 44 126 62 Z" fill="{accent}"/><path d="M60 120 Q30 130 44 156 Q62 142 72 132 Z" fill="{accent}"/>',
     "spikes": "".join(f'<path d="M{x} {y} l14 -26 l14 26 Z" fill="{accent}"/>' for x,y in [(70,62),(106,48),(142,62)]),
     "unicorn": f'<path d="M120 8 L134 54 L106 54 Z" fill="{accent}"/><path d="M112 32 L128 26 M108 46 L132 40" stroke="#ffffff" stroke-width="4" opacity="0.7"/><path d="M58 84 L64 40 L98 62 Z" fill="{face}"/><path d="M182 84 L176 40 L142 62 Z" fill="{face}"/><path d="M64 150 Q44 100 70 62 Q58 116 82 150 Z" fill="{accent}"/>',
     "helmet": f'<circle cx="120" cy="120" r="92" fill="#ffffff" opacity="0.16"/><circle cx="120" cy="120" r="92" fill="none" stroke="{accent}" stroke-width="10"/>',
     "ring": f'<ellipse cx="120" cy="142" rx="104" ry="26" fill="none" stroke="{accent}" stroke-width="13" transform="rotate(-12 120 142)"/>',
     "sunrays": "".join(f'<line x1="{120+78*math.cos(math.radians(a)):.0f}" y1="{120+78*math.sin(math.radians(a)):.0f}" x2="{120+104*math.cos(math.radians(a)):.0f}" y2="{120+104*math.sin(math.radians(a)):.0f}" stroke="{accent}" stroke-width="13" stroke-linecap="round"/>' for a in range(0,360,30)),
     "comet": f'<path d="M64 84 Q14 60 8 18 Q52 34 86 58 Z" fill="{accent}" opacity="0.75"/><path d="M58 116 Q8 112 2 84 Q44 84 78 96 Z" fill="{accent}" opacity="0.5"/>',
    }
    return m.get(kind, "")

def face_shape(kind, face, accent):
    if kind == "ghost":
        return f'<path d="M52 206 V116 A68 68 0 0 1 188 116 V206 L164 186 L142 206 L120 186 L98 206 L76 186 Z" fill="{face}"/>'
    if kind == "tentacles":
        legs = "".join(f'<path d="M{x} 176 q-6 26 8 34 q12 -10 8 -34 Z" fill="{face}"/>' for x in (62,92,122,152))
        return legs + f'<path d="M48 178 V118 A72 72 0 0 1 192 118 V178 Z" fill="{face}"/>'
    if kind == "star":
        pts=[]
        for i in range(10):
            r = 92 if i%2==0 else 44
            a = math.radians(-90+i*36)
            pts.append(f"{120+r*math.cos(a):.0f},{122+r*math.sin(a):.0f}")
        return f'<polygon points="{" ".join(pts)}" fill="{face}"/>'
    if kind == "moon":
        return f'<path d="M168 34 A92 92 0 1 0 168 206 A72 72 0 1 1 168 34 Z" fill="{face}"/>'
    if kind == "rocket":
        return (f'<path d="M62 176 Q34 206 40 228 Q72 218 88 196 Z" fill="{accent}"/>'
                f'<path d="M178 176 Q206 206 200 228 Q168 218 152 196 Z" fill="{accent}"/>'
                f'<path d="M120 18 Q172 66 168 150 Q166 196 146 210 H94 Q74 196 72 150 Q68 66 120 18 Z" fill="{face}"/>'
                f'<path d="M120 18 Q146 42 158 78 H82 Q94 42 120 18 Z" fill="{accent}"/>'
                f'<circle cx="120" cy="122" r="40" fill="#bae6fd" stroke="{accent}" stroke-width="7"/>')
    if kind == "antenna":  # testa robot squadrata
        return f'<rect x="50" y="52" width="140" height="140" rx="34" fill="{face}"/><rect x="66" y="72" width="108" height="96" rx="24" fill="#111827"/>'
    return f'<circle cx="120" cy="126" r="72" fill="{face}"/>'

def eyes(kind, dark="#1c1917"):
    if kind == "big":
        return (f'<circle cx="92" cy="118" r="17" fill="#ffffff"/><circle cx="148" cy="118" r="17" fill="#ffffff"/>'
                f'<circle cx="94" cy="120" r="9" fill="{dark}"/><circle cx="146" cy="120" r="9" fill="{dark}"/>'
                f'<circle cx="97" cy="116" r="3" fill="#fff"/><circle cx="149" cy="116" r="3" fill="#fff"/>')
    if kind == "happy":
        return f'<path d="M76 122 Q92 104 108 122 M132 122 Q148 104 164 122" fill="none" stroke="{dark}" stroke-width="8" stroke-linecap="round"/>'
    if kind == "sleepy":
        return f'<path d="M76 118 Q92 130 108 118 M132 118 Q148 130 164 118" fill="none" stroke="{dark}" stroke-width="8" stroke-linecap="round"/>'
    if kind == "wink":
        return f'<circle cx="92" cy="118" r="9" fill="{dark}"/><path d="M132 118 Q148 128 164 118" fill="none" stroke="{dark}" stroke-width="8" stroke-linecap="round"/>'
    if kind == "robot":
        return f'<circle cx="94" cy="112" r="11" fill="#fde047"/><circle cx="146" cy="112" r="11" fill="#fde047"/>'
    return f'<circle cx="92" cy="118" r="9" fill="{dark}"/><circle cx="148" cy="118" r="9" fill="{dark}"/><circle cx="95" cy="114" r="3" fill="#fff"/><circle cx="151" cy="114" r="3" fill="#fff"/>'

def mouth(kind, accent, dark="#1c1917"):
    m = {
     "smile": f'<path d="M96 148 Q120 170 144 148" fill="none" stroke="{dark}" stroke-width="8" stroke-linecap="round"/>',
     "open": f'<ellipse cx="120" cy="156" rx="17" ry="21" fill="{dark}"/><ellipse cx="120" cy="166" rx="10" ry="8" fill="#f472b6"/>',
     "cat": f'<path d="M120 146 Q108 160 94 150 M120 146 Q132 160 146 150" fill="none" stroke="{dark}" stroke-width="7" stroke-linecap="round"/>',
     "beak": f'<path d="M104 142 L136 142 L120 164 Z" fill="#f59e0b"/>',
     "fangs": f'<path d="M90 146 Q120 172 150 146 Q120 158 90 146 Z" fill="{dark}"/><path d="M100 152 L106 152 L103 164 Z M134 152 L140 152 L137 164 Z" fill="#ffffff"/>',
     "flat": f'<rect x="94" y="146" width="52" height="10" rx="5" fill="#fde047"/>',
     "pig": f'<ellipse cx="120" cy="152" rx="24" ry="17" fill="{accent}"/><circle cx="111" cy="152" r="4.5" fill="{dark}"/><circle cx="129" cy="152" r="4.5" fill="{dark}"/>',
     "nose-big": f'<ellipse cx="120" cy="140" rx="15" ry="21" fill="{dark}"/><path d="M102 168 Q120 180 138 168" fill="none" stroke="{dark}" stroke-width="7" stroke-linecap="round"/>',
     "trunk": f'<path d="M108 140 Q104 186 128 196 Q146 202 148 186" fill="none" stroke="#a5b4fc" stroke-width="26" stroke-linecap="round"/><path d="M108 140 Q104 186 128 196" fill="none" stroke="#818cf8" stroke-width="4" stroke-linecap="round" opacity="0.6"/>',
     "snout": f'<ellipse cx="120" cy="154" rx="34" ry="25" fill="{accent}"/><ellipse cx="120" cy="144" rx="11" ry="8" fill="{dark}"/><path d="M120 152 V160 M120 160 Q108 170 98 162 M120 160 Q132 170 142 162" fill="none" stroke="{dark}" stroke-width="6" stroke-linecap="round"/>',
    }
    return m.get(kind, m["smile"])

def extra(kind, face, accent):
    m = {
     "blush": '<ellipse cx="72" cy="146" rx="13" ry="8" fill="#f472b6" opacity="0.55"/><ellipse cx="168" cy="146" rx="13" ry="8" fill="#f472b6" opacity="0.55"/>',
     "belly": f'<ellipse cx="120" cy="182" rx="42" ry="30" fill="{accent}" opacity="0.85"/>',
     "mask": f'<path d="M52 108 Q120 84 188 108 Q186 146 150 142 Q132 140 120 128 Q108 140 90 142 Q54 146 52 108 Z" fill="{accent}"/>',
     "mask-soft": f'<ellipse cx="92" cy="118" rx="24" ry="19" fill="{accent}" opacity="0.8"/><ellipse cx="148" cy="118" rx="24" ry="19" fill="{accent}" opacity="0.8"/>',
     "stripes-face": "".join(f'<path d="M{x} 62 q4 18 -2 32" stroke="{accent}" stroke-width="9" fill="none" stroke-linecap="round" opacity="0.85"/>' for x in (88,120,152)),
     "spots": "".join(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{accent}" opacity="0.75"/>' for x,y,r in [(72,96,10),(168,88,12),(176,150,9),(64,158,8)]),
     "whiskers": '<path d="M34 140 L70 146 M36 162 L70 156 M206 140 L170 146 M204 162 L170 156" stroke="#94a3b8" stroke-width="5" stroke-linecap="round"/>',
     "beard": f'<path d="M70 150 Q74 214 120 222 Q166 214 170 150 Q146 178 120 176 Q94 178 70 150 Z" fill="{accent if accent != "#111827" else "#e5e7eb"}"/>',
    }
    return m.get(kind, "")

def accessory(kind, accent):
    m = {
     "glasses": '<circle cx="92" cy="118" r="27" fill="none" stroke="#111827" stroke-width="7"/><circle cx="148" cy="118" r="27" fill="none" stroke="#111827" stroke-width="7"/><path d="M119 114 H121 M65 112 L50 104 M175 112 L190 104" stroke="#111827" stroke-width="7" stroke-linecap="round"/>',
     "sunglasses": '<path d="M58 104 H182 L174 140 Q172 154 156 154 H140 Q126 154 122 138 H118 Q114 154 100 154 H84 Q68 154 66 140 Z" fill="#111827"/><path d="M74 114 L96 114 M142 114 L164 114" stroke="#ffffff" stroke-width="6" stroke-linecap="round" opacity="0.55"/>',
     "bow": '<path d="M164 58 L196 40 Q204 66 196 88 Z M164 58 L134 42 Q128 68 136 88 Z" fill="#e50914"/><circle cx="165" cy="64" r="11" fill="#b91c1c"/>',
     "cap": '<path d="M58 92 A66 66 0 0 1 182 92 Z" fill="#e50914"/><rect x="44" y="88" width="152" height="15" rx="7" fill="#991b1b"/>',
     "bandana": '<path d="M54 96 A70 70 0 0 1 186 96 L186 78 A70 70 0 0 0 54 78 Z" fill="#e50914"/><circle cx="88" cy="74" r="5" fill="#fff"/><circle cx="128" cy="64" r="5" fill="#fff"/><circle cx="162" cy="76" r="5" fill="#fff"/>',
     "scarf": '<rect x="62" y="182" width="116" height="26" rx="13" fill="#e50914"/><rect x="146" y="198" width="26" height="34" rx="8" fill="#b91c1c"/>',
     "headphones": '<path d="M52 128 A72 72 0 0 1 188 128" fill="none" stroke="#111827" stroke-width="13"/><rect x="34" y="118" width="30" height="52" rx="13" fill="#e50914"/><rect x="176" y="118" width="30" height="52" rx="13" fill="#e50914"/>',
     "starclip": f'<path d="M172 52 l6 13 14 2 -10 10 2 14 -12 -7 -12 7 2 -14 -10 -10 14 -2 Z" fill="{accent}"/>',
     "wizard": '<path d="M120 4 L162 96 H78 Z" fill="#4c1d95"/><ellipse cx="120" cy="98" rx="78" ry="15" fill="#3730a3"/><path d="M112 44 l4 9 10 1 -7 7 2 10 -9 -5 -9 5 2 -10 -7 -7 10 -1 Z" fill="#f5c518"/>',
     "mask": '<path d="M50 104 Q120 82 190 104 Q188 142 152 140 Q132 138 120 126 Q108 138 88 140 Q52 142 50 104 Z" fill="#1d4ed8"/><circle cx="92" cy="116" r="10" fill="#ffffff"/><circle cx="148" cy="116" r="10" fill="#ffffff"/><circle cx="92" cy="116" r="4.5" fill="#1c1917"/><circle cx="148" cy="116" r="4.5" fill="#1c1917"/>',
     "pirate": '<path d="M46 96 Q120 40 194 96 Q160 78 120 80 Q80 78 46 96 Z" fill="#111827"/><circle cx="120" cy="70" r="13" fill="#f8fafc"/><circle cx="115" cy="68" r="3" fill="#111827"/><circle cx="125" cy="68" r="3" fill="#111827"/><path d="M62 108 a30 30 0 0 0 60 0 Z" fill="#111827"/><path d="M52 96 L66 108" stroke="#111827" stroke-width="6"/>',
    }
    return m.get(kind, "")

def face_features(ear, eye, mou, accent, beard):
    inner = eyes(eye) + mouth("smile" if beard else mou, accent)
    if ear == "moon":  # viso nella falce, spostato a sinistra
        return f'<g transform="translate(-34 0)">{inner}</g>'
    if ear == "rocket":  # viso dentro l'oblò
        return f'<g transform="translate(120 122) scale(0.52) translate(-120 -130)">{inner}</g>'
    return inner

def main():
    os.makedirs(OUT, exist_ok=True)
    manifest = []
    for (aid, label, cat, bg1, bg2, face, accent, ear, eye, mou, acc, pat, ext) in SPECS:
        pre_extra = extra(ext, face, accent) if ext in ("mask","mask-soft","stripes-face","spots","belly") else ""
        post_extra = extra(ext, face, accent) if ext in ("blush","whiskers") else ""
        beard = extra(ext, face, accent) if ext == "beard" else ""
        svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" role="img" aria-label="{label}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{bg1}"/><stop offset="1" stop-color="{bg2}"/></linearGradient></defs>
<rect width="240" height="240" fill="url(#g)"/>
{pattern(pat, accent)}
{ears(ear, face, accent)}
{face_shape(ear, face, accent)}
{pre_extra}
{beard}
{face_features(ear, eye, mou, accent, beard)}
{post_extra}
{accessory(acc, accent)}
</svg>
'''
        with open(os.path.join(OUT, aid + ".svg"), "w", encoding="utf-8") as f:
            f.write(svg)
        manifest.append({"id": aid, "label": label, "category": cat, "src": f"/avatars/{aid}.svg", "color": bg1})
    print(json.dumps(manifest, ensure_ascii=False, indent=1))
    print("count", len(manifest))

if __name__ == "__main__":
    main()
