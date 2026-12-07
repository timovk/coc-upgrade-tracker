# Data acquisition and verification strategy

> Rule zero: the app never shows a number that did not come from a source listed here. A missing value is
> shown as **missing**, never estimated.

## 1. Sources evaluated (December 2026)

| Source | What it offers | Access | Verdict |
|---|---|---|---|
| **Official game data files** (`game-assets.clashofclans.com/<fingerprint>/logic/*.csv`) | The game's own tables for every building, trap, troop, spell, hero, pet, equipment item, guardian, helper and per-TH building count. Includes English names (`localization/texts.csv`). | Public CDN. Files are signed and LZMA-compressed and addressed by a content fingerprint. | **Primary source.** These numbers are what the game itself uses. |
| **Clash of Clans Wiki** (`clashofclans.fandom.com`, MediaWiki API) | Hand-maintained level tables (cost, time, TH, Lab/Pet House/Blacksmith level) and patch-note summaries. | Public API (`action=parse&prop=wikitext`). | **Independent cross-check.** Every level is compared automatically (`verify_wiki.py`). |
| **Clash Ninja** (`clash.ninja`) | Upgrade tracker with its own database. | Rendered website with no public data API. Its terms do not invite scraping. | Spot checks by hand only. |
| **Official Clash of Clans API** (`api.clashofclans.com`) | A player's troop, spell, hero, pet and equipment *levels*. | Needs a developer key bound to an IP address. Exposes **no costs, times or building levels**. | **Not a data source for this app.** It doesn't expose costs, as you suspected. |
| `clashofclans.js` npm package (5.1.21, 24 Nov 2026) | JSON derived from the same game files (troops, spells, heroes, pets, equipment, 12 buildings). | npm registry. | **Third-party cross-check of the parser.** It was built from the same fingerprint, so any disagreement points at a parsing bug on one side. |
| `coc.py` PyPI package (4.0.0, Dec 2025) | JSON derived from game files, but at TH18 and before the Nov 2026 rebalance. | PyPI. | **Rejected: stale.** TH19 cut ~290 upgrade costs and times. |

## 2. Chosen strategy

1. **Automatic retrieval.** `data-pipeline/build_data.py --fingerprint <sha>` downloads `fingerprint.json` plus 11 logic CSVs and the English texts, strips the 68-byte `Sig:` header, decodes the LZMA payload and parses the CSVs.
2. **Normalisation.** The game files use *different conventions per file*, which is the main accuracy risk. All of them are normalised into one rule: **`levels[n]` holds the cost and time to reach level `n+1`, and the requirements for that level.** The conventions decoded:
   | File | Cost and time on row *N* means | Requirement on row *N* means |
   |---|---|---|
   | `buildings.csv`, `traps.csv` | cost to build or upgrade *to* level N | TH needed for level N (blank = same as the previous level) |
   | `characters.csv`, `spells.csv`, `pets.csv` | cost to upgrade *from N to N+1* (last row is blank) | Lab / Pet House level needed for level N |
   | `heroes.csv` | cost to upgrade *from N to N+1* | TH and Hero Hall level needed for level N |
   | `character_items.csv` (equipment) | Ore to upgrade *from N to N+1* | Blacksmith level needed for level N |
   | `upgrade_data.csv` (guardians) | `UpgradeLevel` k = upgrade to level k+1 | TH for that upgrade |
3. **Town Hall requirements for research items** come from the facility's own TH requirement. Example: Barbarian level 14 needs Lab 17, and Lab 17 needs TH19, so Barbarian 14 needs TH19.
4. **Per-TH counts** come from `townhall_levels.csv`. Blank cells carry the previous TH's value forward.
5. **Validation (the build fails on any of these):** an item at a released level with no cost, non-monotonic TH requirements, a requirement above the newest TH, a negative value, a duplicate id, or a name missing from the text file.
6. **Provenance** is written into the data file: game version, fingerprint, retrieval timestamp, per-item source file, and the date of the last wiki cross-check.
7. **Independent verification.** `verify_wiki.py` fetches each item's wiki page, parses its level tables, and compares cost, time and TH/facility requirement per level. Results go to `public/data/verification.json`, which the app reads to show *Verified*, *Mismatch* or *Not cross-checked* per item.

## 3. Inclusion rules (Home Village only)

Included: every building, trap and wall with a released level; every trainable troop, spell and siege machine; squads; heroes; pets; guardians; hero equipment (common, epic, legendary); gear-ups (Cannon, Archer Tower, Mortar); and merged defences (Ricochet Cannon, Multi-Archer Tower, Multi-Gear Tower, Super Wizard Tower, Firecracker Tower).

Excluded, and listed in the app's *Data & Sources* page with the reason:

| Excluded | Reason |
|---|---|
| Event and seasonal troops and spells (`EnabledByCalendar`) | Temporary, no permanent upgrades. |
| Super Troops | Have no upgrades of their own; their level follows the base troop. Shown for reference. |
| Seasonal defence (Crafting Station modules) | Reset every season. |
| Town Hall weapons | The game file now has a single level at no cost (the TH16 and TH17 weapons were merged into the TH level). |
| Supercharges (`mini_levels.csv`) | Optional, removable boosts that were partly removed at TH19. Planned as a later optional module (see roadmap). |
| Builder Base, Clan Capital | Out of scope by choice. |
| Gem prices, Wall Rings, Books and Hammers | Not resource costs. Players can record their effect through custom time reductions. |
| Research, hero, pet and equipment levels with no price in the game file | **Not released yet.** Counting them would inflate totals. |

A blank `TownHallLevel` on a building row is **not** an unreleased marker. The game reads a blank integer as 0,
meaning no extra requirement. The only case (Firecracker Tower level 2) inherits TH19, which matches the wiki and
patch notes. The pipeline logs each such case as a warning.

## 4. Discounts never touch base data

Base values in `game-data.json` are immutable at runtime. Modifiers are layered at calculation time in this order (see `engine/modifiers.ts`):

1. **Base** cost and time from the data file.
2. **Event discount** (temporary %, optional end date) for builder and research costs and times.
3. **Gold Pass** builder and research boost (0/10/15/20%). It applies to cost *and* time using the game's documented rounding: costs round fractions **up**; times under 30 min keep whole seconds; 30 min–1 day rounds **down** to 10 min; over 1 day rounds **down** to the hour.
4. **Player-specific reductions** (custom % per worker type) for anything not covered above.
5. **Builder's Apprentice / Lab Assistant** are modelled as *N hours of progress per day* in the scheduler, not as a per-upgrade discount.

Every screen can show the base value next to the effective one, and analytics compares the *no boosts*, *Gold Pass 20%* and *my configuration* scenarios side by side.

## 5. Update procedure (no app rebuild needed)

```bash
cd data-pipeline
python3 build_data.py --fingerprint <new sha>   # or --fingerprint-from-npm
python3 verify_wiki.py                          # cross-check, writes verification.json + docs/DATA_REPORT.md
python3 -m unittest discover tests
git add ../public/data && git commit -m "Game data: <version>"
```

**Finding the fingerprint.** The game client learns it from Supercell's login handshake, which has no public HTTP endpoint. Two practical routes:

* `--fingerprint-from-npm` reads it from the latest `clashofclans.js` release, which is republished after each game update. That route was verified on 6 Dec 2026.
* Pass the sha by hand from any community source.

Either way, the pipeline downloads the files from Supercell's own CDN and checks the sha inside `fingerprint.json`, so a wrong fingerprint cannot inject foreign data.

## 6. Known source discrepancies (recorded, not silently resolved)

* **Guardian costs.** The wiki's TH19 patch-note summary says Smasher levels 2–5 now cost 15M/18M/21M/23M and other guardians cost 16.5M/20M/23M/25M. The game files say 13M/16M/19M/21.5M (Smasher) and 18M/22M/26M/28M (Longshot, Logger), and the wiki's level tables on the Smasher, Longshot and Logger pages agree with the game files. The tracker uses the game-file values.

## 7. Artwork (decoration, never data)

The interface shows the official game artwork (© Supercell, used under Supercell's Fan Content Policy) for buildings,
traps, walls, troops, spells, sieges, squads, heroes, pets, guardians, equipment, every Town Hall level and the
resources. `data-pipeline/fetch_art.py` downloads it from the Clash of Clans Wiki (Fandom) and picks one file per
item by fixed rules, so the set looks consistent:

* buildings, traps and walls: the highest-level render (`{Name}{maxLevel}.png`, falling back level by level);
* troops, sieges, squads, pets and guardians: `Avatar_{Name}.png`; heroes: `Avatar_Hero_{Name}.png`;
* spells: `Avatar_{Name}.png` or `{Name}_info.png`; equipment: `{Name}_Equipment.png` or `{Name}.png`;
* a short list of reviewed overrides for buildings with several modes (for example the single-target Inferno Tower);
* otherwise the image of the item's wiki page.

Every image is trimmed, squared and saved as a small WebP in `public/art/`. `public/art/manifest.json` records each
file's wiki file name, source URL, page and download date. Items with no suitable image are listed under `missing`
and show an empty frame in the app. Images are never edited or used to derive numbers. `data-pipeline/tests/test_art.py`
checks that the manifest and the files agree and that every Town Hall and nearly every item has art.
