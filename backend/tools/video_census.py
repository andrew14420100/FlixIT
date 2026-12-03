"""
Censimento dei video ufficiali (trailer, teaser, clip, featurette) per i titoli del catalogo.

Gira in GitHub Actions, che ha accesso a Internet. Solo lettura: sul sito usa le API pubbliche del
catalogo, le altre fonti sono API o pagine pubbliche dei titolari.

    python -m tools.video_census catalog  --out data/catalog.json
    python -m tools.video_census sample   --out data/sample.json
    python -m tools.video_census scan     --catalog data/catalog.json --shard 0 --of 6 [--deep data/sample.json] --out data/scan-0.json
    python -m tools.video_census summary  --scans 'data/scan-*.json' --catalog data/catalog.json --sample data/sample.json --out data/RIEPILOGO.md

Per ogni titolo registra:
- `playable`: video riproducibili nel player del sito (HLS/MP4 diretti) con risoluzione VERIFICATA leggendo
  il manifest (master playlist), lingua, tipo, sottotitoli, fonte;
- `official_links`: video ufficiali elencati da TMDB (YouTube/Vimeo), con la risoluzione DICHIARATA da TMDB
  (non verificata): si mostrano solo come link alla fonte.
"""
from __future__ import annotations

import argparse
import asyncio
import glob
import json
import os
import re
import sys
import time
from collections import Counter
from pathlib import Path

import httpx

SITE = os.environ.get("SITE_URL", "https://doveguardarlo.eu")
TMDB = "https://api.themoviedb.org/3"
TMDB_KEY = os.environ.get("TMDB_API_KEY") or "4f153630f8d7e92d542dde3a38fbddf2"  # chiave pubblica già nel sito
VIDEO_LANGS = "it,en,es,fr,de,ja,ko,null"
UA = {"User-Agent": "DoveGuardarlo-VideoCensus/1.0 (+https://doveguardarlo.eu)"}


def log(*args):
    print(*args, file=sys.stderr, flush=True)


# ---------------------------------------------------------------- catalogo

async def site_json(http: httpx.AsyncClient, path: str, **params):
    for attempt in range(4):
        try:
            r = await http.get(SITE + path, params=params, timeout=60)
            if r.status_code == 200:
                return r.json()
            log("sito", path, params, r.status_code)
        except Exception as exc:  # noqa: BLE001
            log("sito errore", path, exc)
        await asyncio.sleep(3 * (attempt + 1))
    return None


async def cmd_catalog(args):
    """Tutti i titoli raggiungibili sfogliando il catalogo del sito (ordinamento predefinito)."""
    seen, out = set(), []
    async with httpx.AsyncClient(headers=UA) as http:
        for mtype in ("movie", "tv"):
            page = 1
            while page <= args.max_pages:
                data = await site_json(http, "/api/public/archive", type=mtype, page=page)
                items = (data or {}).get("items") or []
                for it in items:
                    key = f"{it.get('type')}:{it.get('tmdbId')}"
                    if it.get("tmdbId") and key not in seen:
                        seen.add(key)
                        out.append({"type": it["type"], "tmdbId": int(it["tmdbId"]), "title": it.get("title"),
                                    "year": str(it.get("release_date") or "")[:4] or None})
                if page % 25 == 0:
                    log(mtype, "pagina", page, "titoli", len(out))
                if not data or not data.get("hasMore") or not items:
                    break
                page += 1
                await asyncio.sleep(args.delay)
    Path(args.out).write_text(json.dumps(out, ensure_ascii=False))
    log("catalogo:", len(out), "titoli")


async def cmd_sample(args):
    """Campione approfondito: home, Top 10 e In arrivo, come li vede un visitatore."""
    seen, out = set(), []

    def add(it, origin):
        tid = it.get("tmdbId") or it.get("tmdb_id") or it.get("id")
        mtype = it.get("type") or it.get("media_type")
        if not tid or mtype not in ("movie", "tv"):
            return
        key = f"{mtype}:{tid}"
        if key in seen:
            return
        seen.add(key)
        out.append({"type": mtype, "tmdbId": int(tid), "title": it.get("title") or it.get("name"), "origin": origin})

    async with httpx.AsyncClient(headers=UA) as http:
        home = await site_json(http, "/api/public/home-bootstrap") or {}
        hero = home.get("hero") or {}
        add(hero.get("media") or hero, "hero")
        for row in home.get("rows") or []:
            for it in (row.get("items") or [])[:20]:
                add(it, "home: " + str(row.get("title") or row.get("id") or ""))
        top = await site_json(http, "/api/public/top10-italia") or {}
        for group in (top.values() if isinstance(top, dict) else [top]):
            for it in (group if isinstance(group, list) else (group or {}).get("items") or []) or []:
                if isinstance(it, dict):
                    add(it, "top10")
        coming = await site_json(http, "/api/public/coming-streaming") or {}
        for it in (coming.get("items") if isinstance(coming, dict) else coming) or []:
            if isinstance(it, dict):
                add(it, "in arrivo")
    Path(args.out).write_text(json.dumps(out, ensure_ascii=False))
    log("campione:", len(out), "titoli", Counter(x["origin"].split(":")[0] for x in out))


# ---------------------------------------------------------------- scansione

async def tmdb(http, path, **params):
    params["api_key"] = TMDB_KEY
    for attempt in range(4):
        try:
            r = await http.get(TMDB + path, params=params, timeout=30)
            if r.status_code == 200:
                return r.json()
            if r.status_code == 429:
                await asyncio.sleep(2 + attempt * 2)
                continue
            return None
        except Exception:  # noqa: BLE001
            await asyncio.sleep(1 + attempt)
    return None


def identity_from(details: dict, mtype: str, tid: int) -> dict:
    date = details.get("first_air_date") if mtype == "tv" else details.get("release_date")
    m = re.search(r"(?:19|20)\d{2}", str(date or ""))
    return {
        "type": mtype, "tmdbId": tid,
        "title": details.get("name") if mtype == "tv" else details.get("title"),
        "original_title": details.get("original_name") if mtype == "tv" else details.get("original_title"),
        "year": int(m.group(0)) if m else None, "release_date": date, "runtime": details.get("runtime"),
        "external_ids": details.get("external_ids") or {}, "provider_pages": {},
    }


def official_links(videos: list[dict]) -> list[dict]:
    rows = []
    for v in videos or []:
        site = v.get("site")
        if site == "YouTube":
            url = f"https://www.youtube.com/watch?v={v.get('key')}"
        elif site == "Vimeo":
            url = f"https://vimeo.com/{v.get('key')}"
        else:
            continue
        rows.append({"site": site, "url": url, "name": v.get("name"), "kind": v.get("type"),
                     "language": v.get("iso_639_1"), "declared_height": v.get("size"),
                     "official": bool(v.get("official")), "published": (v.get("published_at") or "")[:10]})
    return rows


def video_kind(label: str) -> str:
    t = (label or "").lower()
    for word, kind in (("teaser", "Teaser"), ("trailer", "Trailer"), ("clip", "Clip"), ("featurette", "Featurette"),
                       ("dietro le quinte", "Dietro le quinte"), ("behind", "Dietro le quinte"), ("bonus", "Extra")):
        if word in t:
            return kind
    return "Trailer"


def same_video_key(url: str) -> str:
    """Apple pubblica lo stesso video con parametri diversi (l=it, l=it-IT): conta l'id."""
    m = re.search(r"[?&]id=(\d+)", url or "")
    return ("apple:" + m.group(1)) if m and "itunes.apple.com" in url else (url or "")


def playable_row(c) -> dict:
    d = c.to_dict() if hasattr(c, "to_dict") else dict(c)
    label = d.get("trailer_type") or "Trailer"
    return {
        "source": d.get("source"), "url": d.get("manifest_url") or d.get("trailer_url"),
        "page": d.get("provider_page"), "kind": video_kind(label), "label": label, "title": d.get("title"),
        "language": d.get("audio_language"), "height": d.get("height"), "width": d.get("width"),
        "hdr": bool(d.get("hdr")), "dolby_vision": bool(d.get("dolby_vision")), "codec": d.get("codec"),
        "duration": d.get("duration_seconds"),
        "subtitles": sorted({str(s.get("language") or s.get("lang") or "") for s in (d.get("subtitles") or []) if isinstance(s, dict)} - {""}),
        "verified": bool(d.get("verified")), "requires_remux": bool(d.get("requires_remux")),
    }


async def cmd_scan(args):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from services.trailers.providers.apple_tv import AppleTVTrailerProvider
    from services.trailers.manifest import inspect_hls
    from services.trailers.providers.imdb import IMDbTrailerProvider
    from services.trailers.providers.italian_web import ItalianWebTrailerProvider

    catalog = json.loads(Path(args.catalog).read_text())
    deep_keys = set()
    if args.deep and Path(args.deep).exists():
        deep = json.loads(Path(args.deep).read_text())
        deep_keys = {f"{x['type']}:{x['tmdbId']}" for x in deep}
        known = {f"{x['type']}:{x['tmdbId']}" for x in catalog}
        catalog += [x for x in deep if f"{x['type']}:{x['tmdbId']}" not in known]
    mine = [x for i, x in enumerate(catalog) if i % args.of == args.shard]
    if args.limit:
        mine = mine[: args.limit]
    n_deep = sum(1 for x in mine if "%s:%s" % (x["type"], x["tmdbId"]) in deep_keys)
    log(f"shard {args.shard}/{args.of}: {len(mine)} titoli, approfonditi {n_deep}")

    apple, imdb, italian = AppleTVTrailerProvider(all_languages=True, extras=True), IMDbTrailerProvider(), ItalianWebTrailerProvider()

    async def uhd_probe(row: dict) -> None:
        """Apple pubblica alcune anteprime anche in 4K: si prova la variante UHD dello stesso flusso e si
        registra solo se il manifest dichiara davvero una risoluzione più alta (nessuna stima)."""
        url = row.get("url") or ""
        if "itunes.apple.com" not in url or "aec=HD" not in url:
            return
        probe = url.replace("aec=HD", "aec=UHD")
        try:
            async with httpx.AsyncClient(headers=UA, follow_redirects=True) as http:
                found = await inspect_hls(http, probe, source="apple_uhd_probe", confidence=1.0, trailer_type=row.get("label"), official=True, default_language=None)
        except Exception:  # noqa: BLE001
            return
        best = max(found or [], key=lambda c: int(c.height or 0), default=None)
        if best and int(best.height or 0) > int(row.get("height") or 0):
            row["uhd_url"], row["uhd_height"], row["uhd_width"] = probe, best.height, best.width
            row["uhd_hdr"] = bool(best.hdr or best.dolby_vision)
    sem = asyncio.Semaphore(args.concurrency)
    results, started = [], time.time()

    async def one(item):
        mtype, tid = item["type"], int(item["tmdbId"])
        key = f"{mtype}:{tid}"
        deep_item = key in deep_keys
        async with sem:
            async with httpx.AsyncClient(headers=UA) as http:
                details = await tmdb(http, f"/{mtype}/{tid}", append_to_response="external_ids,videos",
                                     include_video_language=VIDEO_LANGS, language="it-IT") or {}
            rec = {"type": mtype, "tmdbId": tid, "title": details.get("title") or details.get("name") or item.get("title"),
                   "deep": deep_item, "official_links": official_links(((details.get("videos") or {}).get("results")) or []),
                   "playable": [], "errors": {}}
            if not details:
                rec["errors"]["tmdb"] = "dettagli non disponibili"
                return rec
            ident = identity_from(details, mtype, tid)
            providers = [("apple_tv", apple)] + ([("imdb", imdb), ("italian_web", italian)] if deep_item or args.all_providers else [])
            for name, prov in providers:
                try:
                    found = await asyncio.wait_for(prov.discover(ident), timeout=90)
                    rec["playable"] += [playable_row(c) for c in found or []]
                except Exception as exc:  # noqa: BLE001
                    rec["errors"][name] = str(exc)[:200]
            # Stesso video da due percorsi o con parametri diversi: una riga sola, la più alta.
            uniq = {}
            for p in rec["playable"]:
                k = same_video_key(p["url"]) + "|" + str(p.get("language") or "")
                if p["url"] and (k not in uniq or int(p.get("height") or 0) > int(uniq[k].get("height") or 0)):
                    uniq[k] = p
            rec["playable"] = sorted(uniq.values(), key=lambda p: (-(p.get("height") or 0), p.get("source") or ""))
            if deep_item:
                for p in rec["playable"]:
                    await uhd_probe(p)
            return rec

    tasks = [asyncio.create_task(one(x)) for x in mine]
    for i, t in enumerate(asyncio.as_completed(tasks), 1):
        try:
            results.append(await t)
        except Exception as exc:  # noqa: BLE001
            log("errore", exc)
        if i % 100 == 0:
            log(f"{i}/{len(mine)} in {int(time.time() - started)} s")
    Path(args.out).write_text(json.dumps(results, ensure_ascii=False))
    log("fatto:", len(results))


# ---------------------------------------------------------------- riepilogo

def cmd_summary(args):
    rows = []
    for f in sorted(glob.glob(args.scans)):
        rows += json.loads(Path(f).read_text())
    by_key = {f"{r['type']}:{r['tmdbId']}": r for r in rows}
    rows = list(by_key.values())
    total = len(rows)
    playable = [r for r in rows if r["playable"]]
    links_only = [r for r in rows if not r["playable"] and r["official_links"]]
    nothing = [r for r in rows if not r["playable"] and not r["official_links"]]
    def res_class(p):
        w = int(p.get("uhd_width") or p.get("width") or 0)
        h = int(p.get("uhd_height") or p.get("height") or 0)
        if w >= 3800 or h >= 2100: return "4K (2160p)"
        if w >= 2500 or h >= 1400: return "1440p"
        if w >= 1900 or h >= 1000: return "Full HD (1080p)"
        if w >= 1260 or h >= 700: return "HD (720p)"
        return "SD" if (w or h) else "non dichiarata"
    order = ["4K (2160p)", "1440p", "Full HD (1080p)", "HD (720p)", "SD", "non dichiarata"]
    heights = Counter()
    for r in playable:
        heights[min((res_class(p) for p in r["playable"]), key=order.index)] += 1
    sources = Counter(p["source"] for r in playable for p in r["playable"])
    langs = Counter((p.get("language") or "?") for r in playable for p in r["playable"])
    deep = [r for r in rows if r.get("deep")]

    def pct(n, d):
        return f"{(100 * n / d):.1f}%" if d else "–"

    lines = [
        "# Censimento video ufficiali", "",
        f"Titoli analizzati: **{total}** (catalogo sfogliabile del sito + campione).", "",
        "| Copertura | Titoli | Quota |", "| --- | --- | --- |",
        f"| Con almeno un video riproducibile nel player | {len(playable)} | {pct(len(playable), total)} |",
        f"| Solo link alla fonte ufficiale (YouTube/Vimeo) | {len(links_only)} | {pct(len(links_only), total)} |",
        f"| Nessun video ufficiale trovato | {len(nothing)} | {pct(len(nothing), total)} |", "",
        "## Risoluzione massima verificata (dal manifest) dei titoli riproducibili", "",
        "Classe di risoluzione dalla larghezza del flusso: un film in 2,39:1 a 1920×800 è Full HD.", "",
        "| Classe | Titoli |", "| --- | --- |",
        *[f"| {h} | {heights[h]} |" for h in order if heights.get(h)], "",
        "## Video riproducibili per fonte", "", "| Fonte | Video |", "| --- | --- |",
        *[f"| {s} | {n} |" for s, n in sources.most_common()], "",
        "## Lingua audio dei video riproducibili", "", "| Lingua | Video |", "| --- | --- |",
        *[f"| {s} | {n} |" for s, n in langs.most_common(12)], "",
        f"## Campione approfondito ({len(deep)} titoli)", "",
        f"Riproducibili: {sum(1 for r in deep if r['playable'])}, solo link: {sum(1 for r in deep if not r['playable'] and r['official_links'])}, nessuno: {sum(1 for r in deep if not r['playable'] and not r['official_links'])}.", "",
        "| Titolo | Tipo | Video riproducibili | Max verificata (px) | Fonti | Link ufficiali |", "| --- | --- | --- | --- | --- | --- |",
    ]
    for r in sorted(deep, key=lambda r: (-(len(r["playable"])), r["title"] or "")):
        best = max(r["playable"], key=lambda p: int(p.get("uhd_width") or p.get("width") or 0), default=None)
        mx = (f"{best.get('uhd_width') or best.get('width')}×{best.get('uhd_height') or best.get('height')}" if best else "–")
        lines.append(f"| {r['title']} | {'Serie' if r['type'] == 'tv' else 'Film'} | {len(r['playable'])} | {mx} | "
                     f"{', '.join(sorted({p['source'] for p in r['playable']})) or '–'} | {len(r['official_links'])} |")
    Path(args.out).write_text("\n".join(lines) + "\n")
    compact = {k: {"title": r["title"], "playable": r["playable"], "official_links": r["official_links"]} for k, r in by_key.items()}
    Path(args.out).with_name("video-index.json").write_text(json.dumps(compact, ensure_ascii=False))
    print("\n".join(lines[:16]))


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("catalog"); c.add_argument("--out", required=True); c.add_argument("--max-pages", type=int, default=400); c.add_argument("--delay", type=float, default=0.4)
    s = sub.add_parser("sample"); s.add_argument("--out", required=True)
    sc = sub.add_parser("scan"); sc.add_argument("--catalog", required=True); sc.add_argument("--shard", type=int, default=0); sc.add_argument("--of", type=int, default=1)
    sc.add_argument("--deep"); sc.add_argument("--out", required=True); sc.add_argument("--concurrency", type=int, default=4); sc.add_argument("--limit", type=int, default=0)
    sc.add_argument("--all-providers", action="store_true")
    sm = sub.add_parser("summary"); sm.add_argument("--scans", required=True); sm.add_argument("--catalog"); sm.add_argument("--sample"); sm.add_argument("--out", required=True)
    args = ap.parse_args()
    if args.cmd == "summary":
        cmd_summary(args)
    else:
        asyncio.run({"catalog": cmd_catalog, "sample": cmd_sample, "scan": cmd_scan}[args.cmd](args))


if __name__ == "__main__":
    main()
