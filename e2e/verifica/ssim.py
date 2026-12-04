"""Confronta le schermate dei trailer (produzione = riferimento, anteprima = dopo): SSIM e nitidezza.
Uso: python ssim.py <cartella qualita>  -> scrive ssim.json nella cartella."""
import json, sys, pathlib
import numpy as np
from PIL import Image
from skimage.metrics import structural_similarity, peak_signal_noise_ratio
from scipy import ndimage

root = pathlib.Path(sys.argv[1])
rows = json.loads((root / "qualita.json").read_text())
out = []
def sharp(a):
    return float(ndimage.laplace(a.astype(float)).var())
for case in sorted({r["case"] for r in rows}):
    p = next((r for r in rows if r["case"] == case and r["target"] == "produzione" and r.get("shot")), None)
    a = next((r for r in rows if r["case"] == case and r["target"] == "anteprima" and r.get("shot")), None)
    row = {"case": case, "produzione": p and {k: p.get(k) for k in ("videoW", "videoH", "ratio", "boxW", "dpr")}, "anteprima": a and {k: a.get(k) for k in ("videoW", "videoH", "ratio", "boxW", "dpr", "cap")}}
    if p and a:
        x = np.asarray(Image.open(root / p["shot"]).convert("L"))
        y = np.asarray(Image.open(root / a["shot"]).convert("L"))
        h, w = min(x.shape[0], y.shape[0]), min(x.shape[1], y.shape[1])
        x, y = x[:h, :w], y[:h, :w]
        row["ssim"] = round(float(structural_similarity(x, y, data_range=255)), 4)
        row["psnr"] = round(float(peak_signal_noise_ratio(x, y, data_range=255)), 2)
        row["nitidezza"] = {"produzione": round(sharp(x), 1), "anteprima": round(sharp(y), 1)}
    out.append(row)
(root / "ssim.json").write_text(json.dumps(out, indent=1))
print(json.dumps(out, indent=1))
