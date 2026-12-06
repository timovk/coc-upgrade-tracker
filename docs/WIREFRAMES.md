# UI wireframes

Design language: dark slate background, Clash-style warm accents (gold `#F5C542`, elixir `#D04BE0`, dark elixir
`#6B5BD6`, ores in their own colours), and rounded cards with chunky borders. The interface uses system fonts and no
decorative animation. Touch targets are at least 44 px.

## Navigation

The brief lists 8 destinations. Eight labelled tabs don't fit a 360 px phone at 44 px per touch target, so the
**mobile bottom bar has 6 slots** and the last opens a sheet:

```
┌────────────────────────────────────────────┐
│ ⌂ Home │ 🏰 Build │ ⚔ Army │ 👑 Heroes │ 💎 Gear │ ⋯ More │
└────────────────────────────────────────────┘
More → Upgrade Queue · Analytics · Resource Planner · Settings · Data & Sources
```

The icons are original SVGs; the emoji above are placeholders for the wireframe only. On desktop and Chromebook
(≥ 900 px), a **left sidebar** lists all nine destinations.

## Dashboard (mobile)

```
┌────────────────────────────────────────────┐
│ TH 15 · Chief Timo            ⚙            │
│ ⚠ DATA: game v19.32.5 · verified 06 Dec 26 │ ← tap → Data & Sources
├────────────────────────────────────────────┤
│  ACCOUNT 62%  ████████████░░░░░░░          │
│  TH15 maxed 81%  ·  next: TH16             │
├──────────────┬─────────────────────────────┤
│ Gold   412M  │ Elixir 388M  │ DE  4.1M     │  ← remaining to max current TH
│ Shiny 61k    │ Glowy 3.2k   │ Starry 410   │
├────────────────────────────────────────────┤
│ Time to max TH15                            │
│  Builders 214d → 43d with 5 builders        │
│  Lab 380d · Pet House 41d                   │
│  Estimate: 380 days (lab-bound)             │
├────────────────────────────────────────────┤
│ By category          done   remaining       │
│ Defenses   ███████░  78%    92 upgrades     │
│ Traps      █████████ 96%     3              │
│ Troops     █████░░░  61%    37              │
│ …                                           │
├────────────────────────────────────────────┤
│ Suggested next (affordable now)            │
│ ▸ Inferno Tower #2  8 → 9   12M Gold  9d   │
│ ▸ Lightning Spell 9 → 10  ⚗ 7.5M  8d       │
└────────────────────────────────────────────┘
```

## Buildings list (mobile)

```
┌────────────────────────────────────────────┐
│ 🔍 Search buildings…        [Filter ▾]     │
│ Defense · Resource · Army · Traps · Walls  │ ← chips
├────────────────────────────────────────────┤
│ Cannon                        5/7 maxed    │
│ ████████████████░░░░ 18/21 max at TH15     │
│ #1 [−] 21 [+]  #2 [−] 21 [+] … #6 [−] 18 [+]│
│ Remaining 24.6M Gold · 41d builder time    │
│ [Set all to max] [+ Queue]                  │
├────────────────────────────────────────────┤
│ Ricochet Cannon        🔒 TH16              │
└────────────────────────────────────────────┘
```

Tapping a card opens a **detail sheet** with a per-level table (cost, time, TH requirement, verification badge)
and the base and effective (discounted) values side by side.

## Equipment and Ore

```
┌────────────────────────────────────────────┐
│ ORE         balance   needed   remaining   │
│ Shiny        8,420    61,300    52,880     │
│ Glowy          410     3,200     2,790     │
│ Starry          38       410       372     │
│ Goal: MAX ALL EQUIPMENT  ☑ include unowned │
│ ██████████░░░░░ 58% of Ore invested        │
│ Farming estimate: 214 days (Starry-bound)  │
├────────────────────────────────────────────┤
│ BARBARIAN KING                              │
│ Barbarian Puppet  C  15/18  ⚒ 7,500 ✨ 1,200│
│ Giant Gauntlet    E  21/27  ⚒ …  ⭐ 300     │
└────────────────────────────────────────────┘
```

## Upgrade queue

```
┌────────────────────────────────────────────┐
│ Builders 5 (1 unavailable)  ⏸ Pause plan   │
│ Earliest completion: 14 Mar 2027           │
├────────────────────────────────────────────┤
│ ≡ Inferno Tower #1  9→10  B2  12 Dec→21 Dec │ ← drag handle ≡ / ↑↓ buttons
│ ≡ X-Bow #3          10→11 B3  12 Dec→20 Dec │
│ ≡ Lightning 10→11   LAB       12 Dec→22 Dec │
│   [✓ Done] [✕ Remove]                       │
└────────────────────────────────────────────┘
```

## Desktop

```
┌──────────────┬───────────────────────────────────────────────────┐
│ CLASH TRACKER│  Dashboard                                         │
│ ⌂ Dashboard  │  ┌─────────┬─────────┬─────────┐                   │
│ 🏰 Buildings │  │ Account │ Res.    │ Time    │  (3-column grid)  │
│ ⚔ Army      │  └─────────┴─────────┴─────────┘                   │
│ 👑 Heroes    │  Category table · charts · suggestions             │
│ 💎 Equipment │                                                    │
│ ⏱ Queue      │                                                    │
│ 📈 Analytics │                                                    │
│ 💰 Planner   │                                                    │
│ ⚙ Settings   │                                                    │
│ ⓘ Data       │                                                    │
└──────────────┴───────────────────────────────────────────────────┘
```
