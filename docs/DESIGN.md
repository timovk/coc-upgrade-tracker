# Design system: "war room"

The app should feel like a planning table in a Clash of Clans war room: warm dark stone, gold trim, parchment-coloured
text, ledgers instead of dashboard cards, and the game's own artwork for every game object. Everything lives in
`src/styles.css` (tokens and classes) and `src/ui/components/` (the building blocks).

## Principles

1. **Structure comes from rules and alignment, not boxes.** Sections are a gold small-caps title with a hairline
   rule; content sits on the page. There are no nested cards, drop shadows, glows, gradients or glass effects.
2. **One accent.** Gold marks what to look at (the current page, primary actions, section titles, the next level).
   Green appears only for maxed or done. Red appears only for blockers, shortfalls and the bottleneck.
3. **Game things wear game art; tools wear line icons.** Buildings, troops, heroes, equipment, Town Halls and
   resources always use the official artwork. Plain line icons are used only for actions (queue, sort, delete, close).
   Missing art shows an empty dashed frame, never a stand-in.
4. **Dense, scannable, aligned.** Lists are ledgers with fixed columns: art, name and levels, progress, remaining
   cost, time left, status. Numbers are tabular and right-aligned.
5. **Prominence is earned.** The display face (Lilita One) is reserved for the Town Hall level and a handful of
   headline figures (earliest completion, bottleneck, data date). Everything else is set in Barlow.

## Tokens

| Group | Tokens |
|---|---|
| Surfaces (warm) | `--ink-0 #0f0c0a` inputs · `--bg #15120f` page · `--stone-1 #1b1714` rail, drawer · `--stone-2 #231e1a` hover · `--stone-3 #2c2520` selected |
| Rules | `--rule #322923` hairlines · `--rule-2 #4a3d33` table heads and frames |
| Text | `--text #efe6d5` · `--text-2 #c6b8a2` · `--muted #958775` · `--faint #6f6355` |
| Accent | `--gold #e8b64a` · `--gold-hi #f6cf6e` · `--gold-lo #a8791f` · `--gold-ink #2a1d05` (text on gold) |
| States | `--green #86c25a` / `--green-ink #a9da84` · `--red #e0573f` / `--red-ink #f28d76` |
| Chart series | builders `#c4902a` · Laboratory `#a955d4` · Pet House `#00a3ad` (checked for colour-vision deficiency on `--stone-1`; always shown with a legend and lane labels) |
| Shape | radius `3px`; a faint SVG grain on the page, rail and drawer |

## Typography

| Role | Face | Use |
|---|---|---|
| Display | Lilita One 400 | Town Hall level, headline figures |
| Labels | Barlow Semi Condensed 500–700 | page and section titles, item names, buttons, tabs, table heads (small caps with tracking) |
| Text | Barlow 400–600 | body, numbers, notes |

All three are SIL Open Font License fonts, bundled from `@fontsource` (Latin subset only).

## Layout

* **Phone (default):** sticky village bar (Town Hall, Gold, Elixir, Dark Elixir, idle builders) and a bottom tab bar
  with art for Village, Build, Army, Heroes, Gear, plus More (with the planned-upgrade count).
* **Desktop (≥ 960 px):** a fixed left rail: the Town Hall as the brand, then Village / Planning / App groups. The
  village bar shows the page name and the resource counters.
* **Content:** max 1240 px. Two-column `split` from 1080 px; item ledgers gain their full column set from 760 px.
* **Item details:** a drawer from the right on wide screens and a bottom sheet on phones.

## Components (`src/ui/components/common.tsx`)

`PageHead`, `Section`, `Kpis`/`Kpi` (a key-figure strip divided by rules), `Meter` (thin bar, gold → green at 100%),
`CostView` (official resource icons, base value struck through when boosts change it), `TimeView`, `Art`, `ItemArt`,
`ThArt`, `Tag`, `VerBadge`, `Note`, `Empty`, `NumberInput`, `Stepper`, `Toggle` (square switch), `Tabs` (underlined),
`Select`, `SearchBox`, `Field`, `Btn` (default, primary, ghost, danger; small), and `Drawer`.
Charts (`charts.tsx`): `BarList` (one hue from a shared baseline, value at the bar end, the bottleneck in red) and
`Timeline` (one lane per worker with art labels, hatched bars for upgrades already running).
