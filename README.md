# Clash of Clans upgrade tracker (unofficial)

A mobile-first web app that tracks every Home Village upgrade from Town Hall 1 to Town Hall 19: buildings, traps,
walls, troops, spells, siege machines, squads, heroes, pets, guardians and Hero Equipment. It plans builders, the
Laboratory and the Pet House, and estimates when you can afford and finish everything.

**Every cost, time and requirement comes from the game's own data files** (game version 19.32.5). Each level is
cross-checked against the Clash of Clans Wiki, and nothing is ever filled in by guessing.
See [docs/DATA_STRATEGY.md](docs/DATA_STRATEGY.md) and the generated [docs/DATA_REPORT.md](docs/DATA_REPORT.md).

> Unofficial fan-made planner. This content is not affiliated with, endorsed, sponsored, or specifically approved by
> Supercell and Supercell is not responsible for it. For more information see Supercell's Fan Content Policy:
> https://www.supercell.com/fan-content-policy. Game artwork © Supercell.

## Features

| Area | What you get |
|---|---|
| Setup wizard | Town Hall, name and XP; a starting point (maxed for the previous or current TH, or empty); Laboratory, Blacksmith, Pet House and Hero Hall levels; builders; balances and income; Gold Pass and helpers. All editable later. |
| Trackers | Per-instance levels for every building and trap, a wall level histogram (with the 150-walls-at-level-20 rule), troops, spells, sieges, squads, heroes, pets, guardians, gear-ups and merges (Multi-Archer Tower and the others). |
| Equipment & Ore | Owned/level per item, the Blacksmith limit, Ore spent, remaining and % invested, a per-hero breakdown, the MAX ALL EQUIPMENT goal and a farming estimate. |
| Queue | Reorder, remove and mark done. Pause planning with a resume date. Builders work in parallel; the Laboratory and Pet House run separately; unavailable builders; running upgrades; a timeline; the earliest completion date, theoretical or limited by income. |
| Analytics | Overall and per-category completion, a per-group table, progress to the next TH and what it unlocks, remaining resources, scenarios (no boosts, Gold Pass 20%, your configuration, custom), and a max-account projection. |
| Planner | Daily income, days to afford everything, the bottleneck, the most expensive upgrades, and the best next upgrades (5 sort modes, filters, one-tap queue). |
| Data & sources | DATA LAST UPDATED, game version, sources, cross-check status per item, everything that is not tracked and why, the modelling assumptions, and the artwork credit. |
| Persistence | Autosave to `localStorage`, JSON export and import, 3 rolling backups, no account. Works offline (PWA). |

Base costs are never changed. Gold Pass, event and custom reductions are applied on top, and every screen shows the
base value next to the effective one. Gold Pass rounding follows the game: costs round up; times under 30 minutes
are exact; up to 1 day they round down to 10 minutes; longer times round down to the hour.

## Development

```bash
npm install          # Node 22; the data pipeline needs Python 3.12+
npm run dev          # http://localhost:5173
npm test             # engine tests (Vitest)
npm run data:test    # data pipeline tests (Python unittest)
npm run build        # type-check + production build into dist/
```

The app is Preact + TypeScript + Vite. Its runtime dependencies are Preact and three bundled open-licence fonts
(Barlow, Barlow Semi Condensed, Lilita One). Game data is loaded at runtime from `public/data/`, so a data update
needs no code change. The visual design system is described in [docs/DESIGN.md](docs/DESIGN.md).

## Artwork

Buildings, troops, heroes, equipment, Town Halls and resources are shown with the official game artwork
(© Supercell, used under the Fan Content Policy), downloaded from the Clash of Clans Wiki by
`data-pipeline/fetch_art.py` into `public/art/` as small WebP files. `public/art/manifest.json` records the source
file, page and download date of every image. The art is decoration only; no number ever comes from it. Items without
an image show an empty frame. To refresh it:

```bash
python3 data-pipeline/fetch_art.py          # or --only item|th|res
```

Bump `CACHE` in `public/sw.js` afterwards so installed copies fetch the new images.

## Updating the game data

After a game update:

```bash
python3 data-pipeline/build_data.py --fingerprint-from-npm   # or --fingerprint <sha>
python3 data-pipeline/verify_wiki.py                         # cross-check against the wiki
npm run data:test && npm test
```

`build_data.py` refuses to write data that fails validation. `verify_wiki.py` updates
`public/data/verification.json` and `docs/DATA_REPORT.md`. Review every new mismatch. Add it to
`data-pipeline/known_differences.json` only after a third source confirms the game value.

## Deployment

`.github/workflows/pages.yml` runs both test suites and the build on every push and pull request.
On `main` it deploys `dist/` to GitHub Pages. To enable it once, set **Settings → Pages → Source** to
"GitHub Actions". The app uses relative URLs, so it works from any sub-path.

## Known limitations

* **Supercharges** (the extra building levels at TH16 and above) are not tracked yet.
* Builder Base and Clan Capital are out of scope. The Builder Base requirements of gear-ups are shown as notes.
* Two items could not be cross-checked because the wiki has no level table for them: Blizzard Axe (stub page) and
  Shield Brooch (no page). Their numbers come from the game files like everything else.
* Event and custom reductions are applied exactly, because the game does not document their rounding.
  Builder's Apprentice and Lab Assistant are estimated as N hours saved per day.
* Realistic plans ignore storage capacity and spend resources in queue order.

Docs: [architecture](docs/ARCHITECTURE.md) · [data strategy](docs/DATA_STRATEGY.md) · [schema](docs/SCHEMA.md) ·
[design system](docs/DESIGN.md) · [wireframes](docs/WIREFRAMES.md) · [roadmap](docs/ROADMAP.md)
