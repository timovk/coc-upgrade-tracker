# Development roadmap

## Phase 0: Research ✅
* Evaluated data sources and decoded the game file formats and per-file conventions.
* Confirmed TH19 (released 16 Nov 2026) and the current game version 19.32.5 against the wiki.

## Phase 1: Data foundation ✅
* `build_data.py`: fetch, decode, normalise, validate, then write `game-data.json` with provenance.
* `verify_wiki.py`: cross-check every level against the wiki, then write `verification.json` and `DATA_REPORT.md`.
* Pipeline unit tests (decoding, level conventions, carry-forward counts, release detection).

## Phase 2: MVP ✅
* Calculation engine with Vitest coverage: remaining costs and times, modifiers with the game's rounding,
  merges, wall caps, multi-builder and lab scheduling, Ore totals, completion percentages.
* Persistence: autosave, snapshots, JSON export/import, schema migration.
* Screens: setup wizard, dashboard, buildings, army, heroes (+ pets, guardians), equipment + Ore, upgrade queue,
  settings, data & sources.
* PWA: manifest, offline service worker.
* GitHub Pages workflow.

## Phase 3: Analytics and planning ✅
* Analytics: per-category completion charts, resource breakdowns, builder, lab and hero time, scenario comparison
  (no boosts / Gold Pass / my configuration), and the theoretical vs realistic (income-limited) completion date.
* Resource planner: daily income, days to afford the next and all upgrades, shortages, most expensive
  upgrades, best next upgrades, bottleneck resource.
* Multi-TH "time to fully maxed account" projection.

## Phase 4: Later candidates
* Optional **Supercharges** module (`mini_levels.csv`), off by default.
* Optional import of troop, hero and equipment levels from the in-game data export (not requested for the MVP).
* A scheduled GitHub Action that checks for a new game fingerprint and opens a data-update pull request.
* Multiple accounts (the state shape already allows one save per key).
* Builder Base module.
