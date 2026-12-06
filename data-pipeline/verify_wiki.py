#!/usr/bin/env python3
"""Cross-check game-data.json against the Clash of Clans Wiki, level by level.

For every tracked item, fetch the wiki article (rendered HTML via the MediaWiki API), extract its
level tables, and compare cost, time, Town Hall requirement and facility requirement per level.

Writes:
    public/data/verification.json   (read by the app: Verified / Mismatch / Not cross-checked badges)
    docs/DATA_REPORT.md             (human-readable report)

The wiki is a secondary source. A mismatch is reported, never auto-corrected: someone has to decide
which side is wrong (see DATA_STRATEGY.md section 6).
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import datetime as dt
import html
import json
import re
import sys
import time
import urllib.parse
from html.parser import HTMLParser
from pathlib import Path

from coc_csv import env_cache_dir, http_get

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "public" / "data" / "game-data.json"
OUT = HERE.parent / "public" / "data" / "verification.json"
REPORT = HERE.parent / "docs" / "DATA_REPORT.md"
API = "https://clashofclans.fandom.com/api.php"

# Pages whose title differs from the in-game name (checked by hand).
PAGE_ALIASES = {
    "building:workshop": ["Siege Workshop"],
    "building:guardian-shrine": ["Guardian Shrine"],
    "squad:dragons-squad": ["Dragon Squad"],
}


# ------------------------------------------------------------------ HTML tables
class _TableParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tables: list[list[list[dict]]] = []
        self._stack: list[list[list[dict]]] = []
        self._cell: dict | None = None
        self._skip = 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("style", "script", "sup"):
            self._skip += 1
        elif tag == "table":
            self._stack.append([])
        elif tag == "tr" and self._stack:
            self._stack[-1].append([])
        elif tag in ("td", "th") and self._stack and self._stack[-1]:
            self._cell = {
                "th": tag == "th",
                "text": "",
                "rowspan": int(re.sub(r"\D", "", a.get("rowspan") or "1") or 1),
                "colspan": int(re.sub(r"\D", "", a.get("colspan") or "1") or 1),
            }
            self._stack[-1][-1].append(self._cell)
        elif tag == "br" and self._cell is not None:
            self._cell["text"] += " "

    def handle_endtag(self, tag):
        if tag in ("style", "script", "sup"):
            self._skip = max(0, self._skip - 1)
        elif tag == "table" and self._stack:
            self.tables.append(self._stack.pop())
        elif tag in ("td", "th"):
            self._cell = None

    def handle_data(self, data):
        if self._cell is not None and not self._skip:
            self._cell["text"] += data


def extract_tables(page_html: str) -> list[list[list[dict]]]:
    p = _TableParser()
    p.feed(page_html)
    grids = []
    for rows in p.tables:
        grid: list[list[dict | None]] = []
        pending: dict[tuple[int, int], dict] = {}
        for r_idx, row in enumerate(rows):
            out: list[dict | None] = []
            c = 0
            queue = list(row)
            while queue or (r_idx, c) in pending:
                if (r_idx, c) in pending:
                    out.append(pending.pop((r_idx, c)))
                    c += 1
                    continue
                cell = queue.pop(0)
                for dc in range(cell["colspan"]):
                    out.append(cell)
                    for dr in range(1, cell["rowspan"]):
                        pending[(r_idx + dr, c + dc)] = cell
                c += cell["colspan"]
            grid.append(out)
        grids.append(grid)
    return grids


def clean(text: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def parse_int(text: str) -> int | None:
    t = clean(text).replace(",", "").replace(" ", "")
    m = re.match(r"^(\d+(?:\.\d+)?)([kKmM]?)$", t)
    if not m:
        return None
    v = float(m.group(1)) * {"": 1, "k": 1e3, "K": 1e3, "m": 1e6, "M": 1e6}[m.group(2)]
    return int(round(v))


def parse_duration(text: str) -> int | None:
    t = clean(text).lower()
    if t in ("instant", "none", "0", "0s"):
        return 0
    parts = re.findall(r"(\d+)\s*([dhms])", t)
    if not parts or re.sub(r"[\d\sdhms]", "", t):
        return None
    mult = {"d": 86400, "h": 3600, "m": 60, "s": 1}
    return sum(int(n) * mult[u] for n, u in parts)


COLUMN_RULES = [
    ("level", lambda h: h in ("level", "level level", "th level")),
    ("shinyOre", lambda h: "shiny ore" in h),
    ("glowyOre", lambda h: "glowy ore" in h),
    ("starryOre", lambda h: "starry ore" in h),
    ("cost", lambda h: "cost" in h and not any(x in h for x in (
        "training", "boost", "rearm", "gear up", "ammo", "refill", "rebuild", "repair", "summon"))),
    ("time", lambda h: "time" in h and any(x in h for x in ("research", "upgrade", "build"))
     and "training" not in h),
    ("th", lambda h: "town hall" in h and "required" in h),
    ("laboratory", lambda h: "laboratory" in h and "required" in h),
    ("petHouse", lambda h: "pet house" in h and "required" in h),
    ("blacksmith", lambda h: "blacksmith" in h and "required" in h),
    ("heroHall", lambda h: "hero hall" in h and "required" in h),
]


UPGRADE_FIELDS = {"cost", "time", "shinyOre", "glowyOre", "starryOre"}


def level_rows(page_html: str, single_level: bool = False) -> dict[int, dict]:
    """Merge all upgrade tables on a page into {level: {field: value}}.

    Only tables with a cost, time or Ore column count: stat-only tables (e.g. an event variant's
    Level/Town Hall table) must not leak into the comparison. Single-level items (Helper Hut) may
    have a table without a Level column; its first row is then level 1.
    """
    result: dict[int, dict] = {}
    for grid in extract_tables(page_html):
        if not grid:
            continue
        header_rows = 0
        for row in grid:
            if row and all(c is not None and c["th"] for c in row):
                header_rows += 1
            else:
                break
        if header_rows == 0:
            continue
        width = max(len(r) for r in grid)
        headers = []
        for col in range(width):
            parts = []
            for r in grid[:header_rows]:
                if col < len(r) and r[col] is not None:
                    t = clean(r[col]["text"]).lower()
                    if t and (not parts or parts[-1] != t):
                        parts.append(t)
            headers.append(" ".join(parts))
        fields: dict[str, int] = {}
        for col, h in enumerate(headers):
            for name, rule in COLUMN_RULES:
                if name not in fields and rule(h):
                    fields[name] = col
                    break
        if not UPGRADE_FIELDS & fields.keys():
            continue
        if "level" not in fields and not single_level:
            continue
        for r_i, row in enumerate(grid[header_rows:]):
            if "level" not in fields:
                if r_i > 0:
                    break
                level = 1
            elif fields["level"] >= len(row) or row[fields["level"]] is None:
                continue
            else:
                level = parse_int(row[fields["level"]]["text"])
            if level is None:
                continue
            entry = result.setdefault(level, {})
            for name, col in fields.items():
                if name == "level" or col >= len(row) or row[col] is None:
                    continue
                raw = row[col]["text"]
                value = parse_duration(raw) if name == "time" else parse_int(raw)
                if value is None:
                    continue
                if name == "th":
                    entry[name] = min(entry.get(name, value), value)
                else:
                    entry.setdefault(name, value)
    return result


def gear_up_row(page_html: str) -> dict | None:
    for grid in extract_tables(page_html):
        if not grid or not grid[0]:
            continue
        headers = [clean(c["text"]).lower() if c else "" for c in grid[0]]
        if not any("gear up cost" in h for h in headers) or len(grid) < 2:
            continue
        row = grid[1]
        out = {}
        for i, h in enumerate(headers):
            if i >= len(row) or row[i] is None:
                continue
            if "gear up cost" in h:
                out["cost"] = parse_int(row[i]["text"])
            elif "gear up time" in h:
                out["time"] = parse_duration(row[i]["text"])
            elif "home village" in h and "level required" in h:
                out["sourceLevel"] = parse_int(row[i]["text"])
        return out
    return None


# ------------------------------------------------------------------ fetching
def fetch_page(title: str, cache: Path) -> str | None:
    key = cache / (re.sub(r"[^A-Za-z0-9._-]+", "_", title) + ".html")
    if key.exists():
        text = key.read_text(encoding="utf-8")
        return text or None
    qs = urllib.parse.urlencode({
        "action": "parse", "page": title, "prop": "text", "format": "json", "redirects": 1,
    })
    for attempt in range(4):
        try:
            data = json.loads(http_get(f"{API}?{qs}", timeout=60))
            break
        except Exception:  # network hiccup: back off and retry
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)
    if "error" in data:
        key.write_text("", encoding="utf-8")
        return None
    text = data["parse"]["text"]["*"]
    key.write_text(text, encoding="utf-8")
    return text


def candidate_titles(item: dict) -> list[str]:
    name = item["name"]
    titles = list(PAGE_ALIASES.get(item["id"], []))
    if item["kind"] in ("building", "wall", "trap"):
        titles += [f"{name}/Home Village", name, item["internalName"]]
    elif item["kind"] == "gearUp":
        src = name.replace(" gear-up", "")
        titles += [f"{src}/Home Village", src]
    else:
        titles += [f"{name}/Home Village", name, item["internalName"]]
    seen, out = set(), []
    for t in titles:
        if t not in seen:
            seen.add(t)
            out.append(t)
    return out


# ------------------------------------------------------------------ comparison
def compare(item: dict, rows: dict[int, dict]) -> list[dict]:
    mismatches = []
    for lv in item["levels"]:
        w = rows.get(lv["level"])
        n = lv["level"]
        if w is None:
            if n == 1 and item["kind"] not in ("building", "wall", "trap"):
                continue  # unlock level often has no row of its own
            mismatches.append({"level": n, "field": "level", "game": "present", "wiki": "missing"})
            continue
        if item["kind"] == "equipment":
            for ore in ("shinyOre", "glowyOre", "starryOre"):
                game_v = lv["cost"].get(ore, 0)
                if ore in w and w[ore] != game_v:
                    mismatches.append({"level": n, "field": ore, "game": game_v, "wiki": w[ore]})
        elif "cost" in w and lv["cost"]:
            game_v = next(iter(lv["cost"].values()))
            if w["cost"] != game_v:
                mismatches.append({"level": n, "field": "cost", "game": game_v, "wiki": w["cost"]})
        if "time" in w and (lv["time"] or w["time"]) and w["time"] != lv["time"]:
            mismatches.append({"level": n, "field": "time", "game": lv["time"], "wiki": w["time"]})
        if "th" in w and w["th"] != lv["th"] and item["id"] != "building:town-hall":
            mismatches.append({"level": n, "field": "th", "game": lv["th"], "wiki": w["th"]})
        req = lv.get("req")
        if req and req["facility"] in w and n > 1 and w[req["facility"]] != req["level"]:
            mismatches.append({"level": n, "field": req["facility"], "game": req["level"],
                               "wiki": w[req["facility"]]})
    max_game = len(item["levels"])
    extra = sorted(lv for lv in rows if lv > max_game)
    if extra:
        mismatches.append({"level": extra[0], "field": "level", "game": "missing",
                           "wiki": f"levels up to {extra[-1]}"})
    return mismatches


KNOWN = HERE / "known_differences.json"


def apply_known(item_id: str, result: dict, known: dict) -> dict:
    """Attach reviewed explanations. An explanation only applies while the game value is unchanged."""
    mm = result.get("mismatches") or []
    if not mm:
        return result
    for m in mm:
        k = known.get(f"{item_id}|L{m['level']}|{m['field']}")
        if k and k.get("game") == m["game"]:
            m["explanation"] = k["explanation"]
    if all("explanation" in m for m in mm):
        result["status"] = "explained"
    return result


def verify_item(item: dict, cache: Path) -> dict:
    found_page = None
    for title in candidate_titles(item):
        page = fetch_page(title, cache)
        if not page:
            continue
        if item["kind"] == "gearUp":
            g = gear_up_row(page)
            if not g:
                continue
            lv = item["levels"][0]
            mm = []
            if g.get("cost") is not None and g["cost"] != next(iter(lv["cost"].values())):
                mm.append({"level": 1, "field": "cost", "game": next(iter(lv["cost"].values())), "wiki": g["cost"]})
            if g.get("time") is not None and g["time"] != lv["time"]:
                mm.append({"level": 1, "field": "time", "game": lv["time"], "wiki": g["time"]})
            if g.get("sourceLevel") is not None and g["sourceLevel"] != item["prereq"]["level"]:
                mm.append({"level": 1, "field": "sourceLevel", "game": item["prereq"]["level"], "wiki": g["sourceLevel"]})
            return {"status": "mismatch" if mm else "verified", "page": title, "levelsCompared": 1,
                    "mismatches": mm}
        rows = level_rows(page, single_level=len(item["levels"]) == 1)
        if not rows:
            found_page = title
            continue
        mm = compare(item, rows)
        compared = sum(1 for lv in item["levels"] if lv["level"] in rows)
        return {"status": "mismatch" if mm else "verified", "page": title, "levelsCompared": compared,
                "mismatches": mm}
    reason = (f"The wiki page '{found_page}' has no level table yet." if found_page
              else "The wiki has no page for this item yet.")
    return {"status": "unchecked", "levelsCompared": 0, "reason": reason}


# ------------------------------------------------------------------ report
def write_report(data: dict, ver: dict) -> None:
    items = {i["id"]: i for i in data["items"]}
    counts = {"verified": 0, "explained": 0, "mismatch": 0, "unchecked": 0}
    for v in ver["items"].values():
        counts[v["status"]] += 1
    lines = [
        "# Data verification report",
        "",
        "Generated by `data-pipeline/verify_wiki.py`. Do not edit by hand.",
        "",
        f"* Game data: **{data['meta']['game']['version']}** (fingerprint `{data['meta']['game']['fingerprint']}`), "
        f"max Town Hall **{data['meta']['maxTownHall']}**, generated {data['meta']['generatedAt']}",
        f"* Wiki cross-check: {ver['checkedAt']} against {API}",
        f"* Items: **{counts['verified']} match the wiki on every level**, "
        f"**{counts['explained']} with reviewed differences** (game value confirmed), "
        f"**{counts['mismatch']} with unexplained differences**, **{counts['unchecked']} not cross-checked**",
        f"* Levels compared: {sum(v['levelsCompared'] for v in ver['items'].values())} "
        f"of {sum(len(i['levels']) for i in data['items'])}",
        "",
        "Game files are the primary source. A difference means the wiki and the game disagree, and the app shows "
        "a warning on that item.",
        "",
        "## Items with differences",
        "",
    ]
    for iid, v in sorted(ver["items"].items()):
        if v["status"] not in ("mismatch", "explained"):
            continue
        lines.append(f"### {items[iid]['name']} (`{iid}`) · wiki page: {v.get('page')}")
        for m in v["mismatches"][:12]:
            note = f": {m['explanation']}" if m.get("explanation") else ": **UNEXPLAINED, needs review**"
            lines.append(f"* L{m['level']} {m['field']}: game `{m['game']}` · wiki `{m['wiki']}`{note}")
        if len(v["mismatches"]) > 12:
            lines.append(f"* … {len(v['mismatches']) - 12} more")
        lines.append("")
    lines += ["## Not cross-checked", ""]
    for iid, v in sorted(ver["items"].items()):
        if v["status"] == "unchecked":
            lines.append(f"* {items[iid]['name']} (`{iid}`): {v.get('reason')}")
    lines += ["", "## Excluded from tracking", ""]
    for x in data["meta"]["excluded"]:
        extra = f" (`{x['internalName']}`)" if x.get("internalName") else ""
        lines.append(f"* {x['name']}{extra}: {x['reason']}")
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", help="comma-separated item ids to check")
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args(argv)
    data = json.loads(DATA.read_text())
    cache = env_cache_dir() / "wiki"
    cache.mkdir(parents=True, exist_ok=True)
    items = data["items"]
    if args.only:
        wanted = set(args.only.split(","))
        items = [i for i in items if i["id"] in wanted]
    results: dict[str, dict] = {}
    known = {k: v for k, v in json.loads(KNOWN.read_text()).items() if not k.startswith("_")}
    with cf.ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(verify_item, item, cache): item for item in items}
        for fut in cf.as_completed(futures):
            item = futures[fut]
            try:
                results[item["id"]] = apply_known(item["id"], fut.result(), known)
            except Exception as exc:  # network failure: record, never crash the whole run
                results[item["id"]] = {"status": "unchecked", "levelsCompared": 0, "reason": f"Fetch failed: {exc}"}
    ver = {
        "checkedAt": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "wikiApi": API,
        "gameVersion": data["meta"]["game"]["version"],
        "fingerprint": data["meta"]["game"]["fingerprint"],
        "items": dict(sorted(results.items())),
    }
    if args.only:
        for iid, v in sorted(results.items()):
            print(iid, v["status"], v.get("page"), v["levelsCompared"], v.get("mismatches", v.get("reason")))
        return 0
    OUT.write_text(json.dumps(ver, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    write_report(data, ver)
    c = {s: sum(1 for v in results.values() if v["status"] == s)
         for s in ("verified", "explained", "mismatch", "unchecked")}
    print(" ".join(f"{k}={v}" for k, v in c.items()))
    print(f"Wrote {OUT} and {REPORT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
