#!/usr/bin/env python3
"""Download official Clash of Clans artwork for the app's icons, with provenance.

Clash of Clans artwork is (c) Supercell and is used under Supercell's Fan Content Policy
(https://www.supercell.com/fan-content-policy). The images are taken from the Clash of Clans Wiki
(Fandom), which hosts the game's own renders. Nothing is drawn or generated here: an item without a
matching wiki image simply gets no artwork, and the app shows a neutral placeholder.

Writes:
    public/art/item/<item-id>.webp   one icon per tracked item (from the item's wiki page image)
    public/art/th/<level>.webp       the Town Hall at every level (File:Town_Hall<n>.png)
    public/art/res/<key>.webp        resource and worker icons
    public/art/manifest.json         key -> path, wiki file, page and source URL, plus the download date

Usage:
    python3 data-pipeline/fetch_art.py            # everything
    python3 data-pipeline/fetch_art.py --only th  # one group: item, th or res

Needs Pillow (for trimming, squaring and WebP encoding). The app and the tests do not.
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import datetime as dt
import io
import json
import re
import subprocess
import sys
import time
import urllib.parse
from pathlib import Path

import urllib.request

from coc_csv import USER_AGENT

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DATA = ROOT / "public" / "data" / "game-data.json"
VERIFICATION = ROOT / "public" / "data" / "verification.json"
ART = ROOT / "public" / "art"
MANIFEST = ART / "manifest.json"
API = "https://clashofclans.fandom.com/api.php"
WIKI = "https://clashofclans.fandom.com/wiki/"
POLICY = "https://www.supercell.com/fan-content-policy"

# Output edge length in pixels (square, transparent padding). About 2x the largest display size.
SIZE = {"item": 112, "th": 288, "res": 56}

# Resource and worker icons: app key -> wiki file name (checked by hand).
RES_FILES = {
    "gold": "Gold.png",
    "elixir": "Elixir.png",
    "darkElixir": "Dark_Elixir.png",
    "shinyOre": "Shiny_Ore.png",
    "glowyOre": "Glowy_Ore.png",
    "starryOre": "Starry_Ore.png",
    "raidMedals": "Raid_Medal.png",
    "gems": "Gem.png",
    "builder": "Builder.png",
}

# Items whose wiki page image is not a good icon, or that have no page: item id -> wiki file name.
# Filled in after reviewing the contact sheet; every entry names a file that shows that item.
ITEM_FILES: dict[str, str] = {
    # Buildings whose renders carry a mode suffix, or use another file name (checked by hand).
    "building:builders-hut": "Builders_Hut9.png",
    "building:helper-hut": "Helper_Hut.png",
    "building:inferno-tower": "Inferno_Tower12_Single.png",
    "building:x-bow": "X-Bow14_Ground.png",
    "building:spell-tower": "Spell_Tower4_Rage.png",
    "building:multi-gear-tower": "Multi-Gear_Tower4_LongRange.png",
    "building:revenge-tower": "Revenge_Tower2_Dormant.png",
    "spell:revive-spell": "Avatar_Revive_Spell2.png",
}

# The standard file for each kind, tried in order before the page image. Buildings, traps and walls
# use the game render at their highest level (the series Town_Hall1..19 also comes from); units use
# the game's own square unit icons ("Avatar_"), as in the army screens; equipment uses its icon.
CARD_KINDS = {"troop", "siege", "squad", "pet", "guardian"}
LEVEL_KINDS = {"building", "trap", "wall"}


def standard_files(item: dict) -> list[str]:
    n = item["name"].replace(" ", "_")
    kind = item["kind"]
    if kind in CARD_KINDS:
        return [f"Avatar_{n}.png"]
    if kind == "hero":
        return [f"Avatar_Hero_{n}.png"]
    if kind == "spell":
        return [f"Avatar_{n}.png", f"{n}_info.png"]
    if kind == "equipment":
        return [f"{n}_Equipment.png", f"{n}.png"]
    if kind in LEVEL_KINDS:
        bare = n.replace(".", "")
        return [f"{bare}{lv}.png" for lv in range(len(item["levels"]), 0, -1)]
    return []


def art_path(key: str) -> str:
    """Served path (relative to the app) for an art key such as 'item:building:cannon', 'th:15', 'res:gold'."""
    group, _, name = key.partition(":")
    if group not in SIZE or not name:
        raise ValueError(f"bad art key {key!r}")
    return f"art/{group}/{re.sub(r'[^A-Za-z0-9_-]+', '-', name)}.webp"


def get(url: str, tries: int = 5) -> bytes:
    """GET with backoff, for the wiki API."""
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return resp.read()
        except Exception:
            if attempt == tries - 1:
                raise
            time.sleep(1.5 * 2 ** attempt)
    raise AssertionError


def get_image(url: str) -> bytes:
    """Images come through curl: the image CDN answers Python's urllib with 503 "Backend fetch
    failed" for many files that curl receives fine (any headers; seen 7 Dec 2026)."""
    out = subprocess.run(["curl", "-sSfL", "--retry", "4", "--retry-delay", "2", "--retry-all-errors", "-m", "90",
                          "-A", USER_AGENT, url], capture_output=True, check=True)
    return out.stdout


def api(params: dict) -> dict:
    qs = urllib.parse.urlencode({**params, "format": "json"})
    return json.loads(get(f"{API}?{qs}"))


def chunks(seq: list, n: int):
    for i in range(0, len(seq), n):
        yield seq[i:i + n]


def page_images(titles: list[str]) -> dict[str, str]:
    """Wiki page title -> page image file name (after redirects)."""
    out: dict[str, str] = {}
    for batch in chunks(titles, 40):
        d = api({"action": "query", "prop": "pageimages", "piprop": "name", "titles": "|".join(batch), "redirects": 1})
        q = d.get("query", {})
        back = {t: t for t in batch}
        for n in q.get("normalized", []):
            back[n["to"]] = back.get(n["from"], n["from"])
        for r in q.get("redirects", []):
            back[r["to"]] = back.get(r["from"], r["from"])
        for p in q.get("pages", {}).values():
            if "pageimage" in p:
                out[back.get(p["title"], p["title"])] = p["pageimage"]
    return out


def file_urls(files: list[str], width: int) -> dict[str, dict]:
    """File name -> {'thumb': url at `width`, 'page': description page URL}."""
    out: dict[str, dict] = {}
    for batch in chunks(sorted(set(files)), 40):
        d = api({"action": "query", "prop": "imageinfo", "iiprop": "url|size", "iiurlwidth": width,
                 "titles": "|".join(f"File:{f}" for f in batch)})
        for p in d.get("query", {}).get("pages", {}).values():
            info = (p.get("imageinfo") or [None])[0]
            if not info:
                continue
            name = p["title"].split(":", 1)[1].replace(" ", "_")
            # Never upscale: small originals are used as they are.
            thumb = info.get("thumburl") if info.get("width", 0) > width else info["url"]
            out[name] = {"thumb": thumb, "page": info.get("descriptionurl", WIKI + "File:" + name)}
    return out


def square_webp(raw: bytes, size: int) -> bytes:
    from PIL import Image  # only needed when actually downloading

    img = Image.open(io.BytesIO(raw)).convert("RGBA")
    box = img.getchannel("A").getbbox()
    if box:
        img = img.crop(box)
    w, h = img.size
    side = max(w, h)
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.paste(img, ((side - w) // 2, side - h))  # bottom-aligned, like buildings standing on the ground
    if side > size:
        canvas = canvas.resize((size, size), Image.LANCZOS)
    buf = io.BytesIO()
    canvas.save(buf, "WEBP", quality=86, method=6)
    return buf.getvalue()


def item_titles(item: dict, ver: dict) -> list[str]:
    sys.path.insert(0, str(HERE))
    from verify_wiki import candidate_titles  # same page rules as the data cross-check

    page = ver.get(item["id"], {}).get("page")
    titles = ([page] if page else []) + candidate_titles(item)
    return list(dict.fromkeys(titles))


def resolve_items(data: dict, ver: dict) -> dict[str, dict]:
    """art key -> {'file', 'page'} for every item that has a wiki image."""
    wanted: dict[str, dict] = {}
    pending = [i for i in data["items"] if i["id"] not in ITEM_FILES]
    for iid, f in ITEM_FILES.items():
        wanted[f"item:{iid}"] = {"file": f, "page": None}
    exists: set[str] = set()
    for batch in chunks(sorted({f for i in pending for f in standard_files(i)}), 40):
        d = api({"action": "query", "prop": "imageinfo", "titles": "|".join(f"File:{f}" for f in batch)})
        exists |= {p["title"].split(":", 1)[1].replace(" ", "_") for p in d.get("query", {}).get("pages", {}).values()
                   if p.get("imageinfo")}
    no_standard = []
    for item in pending:
        f = next((f for f in standard_files(item) if f in exists), None)
        if f:
            wanted[f"item:{item['id']}"] = {"file": f, "page": None}
        else:
            no_standard.append(item)
    titles = sorted({t for i in no_standard for t in item_titles(i, ver)})
    images = page_images(titles)
    for item in no_standard:
        for t in item_titles(item, ver):
            if t in images:
                wanted[f"item:{item['id']}"] = {"file": images[t], "page": t}
                break
    return wanted


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", choices=sorted(SIZE), help="refresh one group and keep the rest of the manifest")
    args = ap.parse_args(argv)
    data = json.loads(DATA.read_text())
    ver = json.loads(VERIFICATION.read_text())["items"] if VERIFICATION.exists() else {}
    old = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {"art": {}, "missing": []}

    wanted: dict[str, dict] = {}
    if args.only in (None, "res"):
        wanted.update({f"res:{k}": {"file": f, "page": None} for k, f in RES_FILES.items()})
    if args.only in (None, "th"):
        wanted.update({f"th:{n}": {"file": f"Town_Hall{n}.png", "page": "Town Hall"}
                       for n in range(1, data["meta"]["maxTownHall"] + 1)})
    if args.only in (None, "item"):
        wanted.update(resolve_items(data, ver))
        missing_items = [f"item:{i['id']}" for i in data["items"] if f"item:{i['id']}" not in wanted]
    else:
        missing_items = [k for k in old.get("missing", []) if k.startswith("item:")]

    urls: dict[str, dict] = {}
    for group in SIZE:
        files = [w["file"] for k, w in wanted.items() if k.startswith(group + ":")]
        if files:
            urls.update({f"{group}|{f}": u for f, u in file_urls(files, SIZE[group] * 2).items()})

    today = dt.date.today().isoformat()
    art = {k: v for k, v in old.get("art", {}).items() if args.only and not k.startswith(args.only + ":")}
    missing = list(missing_items)

    def fetch(key: str, w: dict):
        group = key.split(":", 1)[0]
        prev = old.get("art", {}).get(key)
        if prev and prev["file"] == w["file"] and (ROOT / "public" / prev["path"]).exists():
            entry = {"path": prev["path"], "file": w["file"], "source": prev["source"], "downloaded": prev["downloaded"]}
            if w.get("page"):
                entry["page"] = w["page"]
            return key, entry  # already downloaded from the same wiki file
        u = urls.get(f"{group}|{w['file'].replace(' ', '_')}")
        if not u:
            return key, None
        out = ART / art_path(key).removeprefix("art/")
        out.parent.mkdir(parents=True, exist_ok=True)
        try:
            webp = square_webp(get_image(u["thumb"]), SIZE[group])
        except Exception as exc:  # recorded as missing, never invented
            print(f"  {key}: {w['file']} failed ({type(exc).__name__}: {exc})", file=sys.stderr)
            return key, None
        out.write_bytes(webp)
        entry = {"path": art_path(key), "file": w["file"], "source": u["page"], "downloaded": today}
        if w.get("page"):
            entry["page"] = w["page"]
        return key, entry

    with cf.ThreadPoolExecutor(max_workers=3) as pool:
        for key, entry in pool.map(lambda kv: fetch(*kv), sorted(wanted.items())):
            if entry:
                art[key] = entry
            else:
                missing.append(key)

    manifest = {
        "generatedAt": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "notice": "Clash of Clans artwork (c) Supercell, used under Supercell's Fan Content Policy. "
                  "Images downloaded from the Clash of Clans Wiki (Fandom).",
        "policy": POLICY,
        "art": dict(sorted(art.items())),
        "missing": sorted(set(missing)),
    }
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    size = sum((ROOT / "public" / e["path"]).stat().st_size for e in art.values())
    print(f"{len(art)} images ({size / 1024:.0f} KB), {len(manifest['missing'])} missing: {', '.join(manifest['missing']) or '-'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
