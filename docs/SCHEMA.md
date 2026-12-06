# Data schemas

There are two separate documents: **game data** (generated, read-only, shared by everyone) and **user state**
(one per player, stored in the browser). The TypeScript source of truth is `src/data/types.ts` and
`src/state/schema.ts`. This file explains the meaning of each field.

## 1. Game data: `public/data/game-data.json`

```ts
interface GameData {
  meta: {
    schemaVersion: 1;
    game: { version: string; fingerprint: string };   // e.g. "19.32.5", "0f8af5eb…"
    maxTownHall: number;                              // 19
    generatedAt: string;                              // ISO timestamp of the pipeline run
    sources: { id: string; name: string; url: string; role: string; retrievedAt: string }[];
    excluded: { name: string; reason: string }[];     // shown on the Data & Sources page
    notes: string[];                                  // known discrepancies etc.
  };
  facilities: Record<FacilityId, number[]>;  // facility level → TH needed, e.g. laboratory[16] = 19
  items: Item[];
  superTroops: { id; name; baseItem; minBaseLevel; boostCost: Cost; boostHours: number }[];
}

type ResourceKey = 'gold' | 'elixir' | 'darkElixir' | 'shinyOre' | 'glowyOre' | 'starryOre';
type Cost = Partial<Record<ResourceKey, number>>;

interface Item {
  id: string;            // stable slug: "building:cannon", "troop:barbarian", "equipment:giant-gauntlet"
  gid?: number;          // game GlobalID, where one exists
  name: string;          // English name from the game's texts.csv
  internalName: string;  // CSV row name (traceability)
  kind: 'building' | 'trap' | 'wall' | 'troop' | 'spell' | 'siege' | 'squad'
      | 'hero' | 'pet' | 'guardian' | 'equipment' | 'gearUp';
  group: string;         // UI grouping: defense | resource | army | core | trap | wall | elixirTroop | darkTroop |
                         // siege | squad | elixirSpell | darkSpell | hero | pet | guardian | equipment | gearUp
  worker: 'builder' | 'laboratory' | 'petHouse' | 'blacksmith';  // who performs the upgrade
  countByTH: number[];   // index = TH-1. Max instances at that TH (0 = locked). Units are 0 or 1.
  levels: Level[];       // levels[0] = level 1. Only RELEASED levels are included.
  levelCaps?: { level: number; maxInstances: number }[];  // walls: only 150 may reach level 20
  merge?: { consumes: { item: string; level: number; gearedUp?: boolean }[] };
  hero?: string;         // equipment & pets: owning hero item id (pets: none)
  rarity?: 'common' | 'epic' | 'legendary';
  unlock?: { facility: FacilityId; level: number } | { heroLevel: number };
  claimable?: boolean;   // equipment obtained from events/shop rather than the Blacksmith
  notes?: string[];      // e.g. "Gear-up also needs Builder Base Double Cannon level 3"
  source: string;        // "buildings.csv", "character_items.csv", …
}

interface Level {
  level: number;
  cost: Cost;            // cost to reach this level from level-1 (level 1 = build/unlock cost)
  altCost?: Cost;        // alternative payment (walls level ≥5: Elixir instead of Gold)
  time: number;          // seconds; 0 = instant
  th: number;            // Town Hall level required to reach this level
  req?: { facility: FacilityId; level: number };  // Lab / Pet House / Blacksmith / Hero Hall level
}
```

**Derived at runtime, never stored:**
* `maxLevelAt(item, th)` = highest `level` with `th ≤ TH`.
* Per-worker totals, scenarios and schedules.

## 2. Verification results: `public/data/verification.json`

```ts
interface Verification {
  checkedAt: string;
  wikiApi: string;
  items: Record<itemId, {
    status: 'verified' | 'mismatch' | 'unchecked';
    page?: string;
    levelsCompared: number;
    mismatches?: { level: number; field: 'cost' | 'time' | 'th' | 'req'; game: unknown; wiki: unknown }[];
    reason?: string;               // why it was not checked
  }>;
}
```

## 3. User state: `localStorage["coc-tracker:v1"]`

```ts
interface UserState {
  schema: 1;
  createdAt: string; updatedAt: string;
  profile: { playerName: string; xpLevel: number | null; townHall: number; setupComplete: boolean };
  village: {
    instances: Record<itemId, number[]>;   // per-instance current level (0 = not built yet)
    walls: Record<number, number>;         // wall level → number of wall pieces
    equipment: Record<itemId, { owned: boolean; level: number }>;
  };
  builders: { count: number; unavailable: { id: string; label: string; until: string | null }[] };
  balances: Record<ResourceKey | 'raidMedals', number>;
  income: Record<ResourceKey, number>;     // average per day
  modifiers: {
    goldPass: { active: boolean; builderPct: 0 | 10 | 15 | 20; researchPct: 0 | 10 | 15 | 20 };
    event: { builderCostPct; builderTimePct; researchCostPct; researchTimePct; until: string | null };
    personal: { builderTimePct; researchTimePct; builderCostPct; researchCostPct };
    helpers: { builderApprentice: number; labAssistant: number };   // helper level = hours per day
  };
  ongoing: { id; itemId; instance: number; toLevel: number; worker; finishesAt: string }[];
  queue: { id; itemId; instance: number; fromLevel: number; toLevel: number;
           worker: Worker; status: 'planned' | 'done'; plannedStart: string | null }[];
  planningPaused: boolean;
  pausedUntil: string | null;           // planned entries start after this date while paused
  goals: { maxAllEquipment: boolean; includeUnownedEquipment: boolean };
  unknownItems: string[];               // item ids from an import that the current data does not know (kept)
}
```

Rules:

* **Facility levels have one source of truth.** The setup wizard edits `village.instances['building:laboratory']` and the other facility entries directly. There is no separate "lab level" field that could drift out of sync.
* **Merges.** If N merged buildings are built, the trailing source instances needed for them are shown as *Merged* and count as complete. Example: 3 Ricochet Cannons use 6 Cannons at level 21.
* **Walls are stored as a histogram**, because a list of 350 wall instances would be unusable.
* **Saves are versioned.** Every save carries `schema`. Imports go through `migrations.ts` and validation. Unknown item ids are kept and flagged, never dropped silently.
