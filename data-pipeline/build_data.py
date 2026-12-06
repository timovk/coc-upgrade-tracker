#!/usr/bin/env python3
"""Build coc-tracker/public/data/game-data.json from the official Clash of Clans game files.

Usage:
    python3 build_data.py --fingerprint <sha>      # a specific game data version
    python3 build_data.py --fingerprint-from-npm   # discover the newest sha (see DATA_STRATEGY.md)
    python3 build_data.py                          # rebuild the version already in game-data.json
    python3 build_data.py --offline                # use only the local cache (no network)

Every game file uses its own convention for which row a cost belongs to. This script normalises all
of them into one rule:

    levels[n] describes reaching level n+1: the cost and time *to reach* it, and the Town Hall
    (and Laboratory / Pet House / Blacksmith / Hero Hall) level *required* for it.

A level without a Town Hall requirement or without a price is not released, and is dropped together
with every level after it. The build fails if validation finds anything suspicious.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
from pathlib import Path

from coc_csv import AssetStore, Entity, env_cache_dir, fingerprint_from_npm, parse_table

HERE = Path(__file__).resolve().parent
DEFAULT_OUT = HERE.parent / "public" / "data" / "game-data.json"
SCHEMA_VERSION = 1

RESOURCES = {
    "Gold": "gold",
    "Elixir": "elixir",
    "DarkElixir": "darkElixir",
    "CommonOre": "shinyOre",
    "RareOre": "glowyOre",
    "EpicOre": "starryOre",
    "Diamonds": "gems",
}

FACILITY_BUILDINGS = {
    "townHall": "Town Hall",
    "laboratory": "Laboratory",
    "petHouse": "Pet House",
    "blacksmith": "Blacksmith",
    "heroHall": "Hero Hall",
    "barracks": "Barracks",
    "darkBarracks": "Dark Barracks",
    "spellFactory": "Spell Factory",
    "darkSpellFactory": "Dark Spell Factory",
    "siegeWorkshop": "Siege Workshop",
    "squadBarracks": "Squad Barracks",
}
PRODUCTION_FACILITY = {
    "Barracks": "barracks",
    "Dark Barracks": "darkBarracks",
    "Siege Workshop": "siegeWorkshop",
    "Squad Barracks": "squadBarracks",
    "Spell Factory": "spellFactory",
    "Dark Spell Factory": "darkSpellFactory",
}
TROOP_GROUP = {
    "barracks": ("troop", "elixirTroop"),
    "darkBarracks": ("troop", "darkTroop"),
    "siegeWorkshop": ("siege", "siege"),
    "squadBarracks": ("squad", "squad"),
}
SPELL_GROUP = {"spellFactory": "elixirSpell", "darkSpellFactory": "darkSpell"}
CORE_BUILDINGS = {"Town Hall", "Clan Castle", "Builders Hut", "Helper Hut", "Guardian Building"}
BUILDING_CLASS_GROUP = {
    "Defense": "defense",
    "Resource": "resource",
    "Army": "army",
    "Worker": "core",
    "Helper": "core",
    "Town Hall": "core",
}
# Player objects that exist in the game files but are deliberately not tracked (with the reason shown
# in the app's Data & Sources page).
EXCLUDED_BUILDINGS = {
    "BOBs Hut": "Comes from Builder Base progress and has a single level. It counts as a builder in Settings.",
    "Crafting Station": "Seasonal defence: its modules reset every season.",
    "Sour Elixir Cauldron": "Event building with no Town Hall building limit.",
}
EXCLUDED_PETS = {"Phoenix Egg": "Spawned by the Phoenix's ability, not a pet you own."}
SILENT_BUILDING_CLASSES = {"Npc", "Npc Town Hall", "NonFunctional"}

NOTES = [
    "Guardian upgrade costs: the wiki's TH19 patch-note summary lists different numbers, but both the game "
    "files and the wiki's own level tables (Smasher, Longshot, Logger pages) give the values used here.",
    "Gear-ups also need a Builder Base building at a certain level. That requirement is shown as a note "
    "because the Builder Base is not tracked.",
    "Town Hall 17 absorbs the Eagle Artillery (the game merges it into the Town Hall).",
]


class BuildError(Exception):
    pass


def to_int(value: str | None) -> int | None:
    if value is None:
        return None
    value = value.strip()
    if not value:
        return None
    return int(float(value))


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower().replace("'", "").replace(".", "")).strip("-")


def seconds(row: dict[str, str], prefix: str) -> int:
    total = 0
    for suffix, factor in (("D", 86400), ("H", 3600), ("M", 60), ("S", 1)):
        total += (to_int(row.get(prefix + suffix)) or 0) * factor
    return total


class GameDataBuilder:
    def __init__(self, store: AssetStore):
        self.store = store
        self.texts = store.texts()
        self.fp = store.fingerprint_json()
        self.items: list[dict] = []
        self.excluded: list[dict] = []
        self.errors: list[str] = []
        self.warnings: list[str] = []
        self._load_tables()

    # ---------------------------------------------------------------- loading
    def _load_tables(self) -> None:
        s = self.store
        self.buildings = {e.name: e for e in s.entities("buildings")}
        self.traps = s.entities("traps")
        self.characters = s.entities("characters")
        self.spells = s.entities("spells")
        self.heroes = s.entities("heroes")
        self.pets = s.entities("pets")
        self.equipment = s.entities("character_items")
        self.guardians = s.entities("guardians")
        self.upgrade_data = {e.name: e for e in s.entities("upgrade_data")}
        self.super_licences = s.entities("super_licences")

        header, rows = parse_table(s.text("logic/townhall_levels.csv"))
        self.max_th = len(rows)
        self.th_counts: dict[str, list[int]] = {}
        for col_idx, col in enumerate(header[1:], start=1):
            values: list[int] = []
            last = 0
            for row in rows:
                cell = row[col_idx] if col_idx < len(row) else ""
                v = to_int(cell)
                if v is not None:
                    last = v
                values.append(last)
            self.th_counts[col] = values

        self.facilities: dict[str, list[int]] = {}
        for fid, bname in FACILITY_BUILDINGS.items():
            ths = []
            for row in self.buildings[bname].rows:
                th = to_int(row.get("TownHallLevel"))
                if th is None:
                    break
                ths.append(max(1, th))
            self.facilities[fid] = ths

        th_rows = self.buildings["Town Hall"].rows
        self.guardian_unlock_th = next(
            (i + 1 for i, r in enumerate(th_rows) if r.get("HousesGuardians") == "TRUE"), None
        )

    # ---------------------------------------------------------------- helpers
    def name_of(self, entity: Entity) -> str:
        tid = entity.first.get("TID", "")
        name = self.texts.get(tid, "")
        if not name:
            raise BuildError(f"No English text for {entity.name!r} (TID {tid!r})")
        return name

    def fac_th(self, facility: str, level: int) -> int | None:
        ths = self.facilities[facility]
        if 1 <= level <= len(ths):
            return ths[level - 1]
        return None

    def count_by_th(self, column: str, first_th: int) -> list[int] | None:
        counts = self.th_counts.get(column)
        if counts is None:
            return None
        return [c if (t + 1) >= first_th else 0 for t, c in enumerate(counts)]

    @staticmethod
    def align_unlock(levels: list[dict], counts: list[int]) -> None:
        """Level 1 is only reachable once the building limit allows one (e.g. Spring Trap: TH4, not TH1)."""
        first = next((t + 1 for t, c in enumerate(counts) if c > 0), None)
        if first is not None and levels[0]["th"] < first:
            levels[0]["th"] = first

    def resource(self, raw: str, context: str) -> str:
        if raw not in RESOURCES:
            raise BuildError(f"Unknown resource {raw!r} in {context}")
        return RESOURCES[raw]

    def exclude(self, name: str, reason: str, internal: str | None = None) -> None:
        entry = {"name": name, "reason": reason}
        if internal and internal != name:
            entry["internalName"] = internal
        if entry not in self.excluded:
            self.excluded.append(entry)

    # ---------------------------------------------------------------- buildings & traps
    def _build_levels(self, entity: Entity, level_col: str, time_prefix: str, context: str):
        levels = []
        res = None
        raw_merges: dict[int, str] = {}
        for idx, row in enumerate(entity.rows):
            level = to_int(row.get(level_col)) or idx + 1
            if row.get("BuildResource"):
                res = row["BuildResource"]
            th = to_int(row.get("TownHallLevel"))
            if th is None:
                if not levels:
                    break
                # A blank int reads as 0 in the game (no extra requirement): the level inherits the
                # previous level's TH. Only Firecracker Tower L2 does this; the wiki lists it at TH19.
                th = levels[-1]["th"]
                self.warnings.append(f"{context} L{level}: blank TownHallLevel, inherited TH{th}")
            cost_v = to_int(row.get("BuildCost")) or 0
            cost = {}
            entry: dict = {"level": level, "cost": cost, "time": seconds(row, time_prefix), "th": max(1, th)}
            if cost_v > 0:
                key = self.resource(res or "", context)
                if key == "gems":
                    entry["gemCost"] = True
                else:
                    cost[key] = cost_v
                    alt = row.get("AltBuildResource")
                    if alt:
                        entry["altCost"] = {self.resource(alt, context): cost_v}
            if row.get("MergeRequirement"):
                raw_merges[level] = row["MergeRequirement"]
            levels.append(entry)
        return levels, raw_merges

    def build_buildings(self) -> None:
        self._pending_merges: list[tuple[dict, int, str]] = []
        for name, e in self.buildings.items():
            r0 = e.first
            if r0.get("VillageType") not in ("", "0"):
                continue  # Builder Base: out of scope
            if r0.get("BuildingClass") in SILENT_BUILDING_CLASSES or name.startswith("Unused"):
                continue
            if name in EXCLUDED_BUILDINGS:
                self.exclude(self.name_of(e), EXCLUDED_BUILDINGS[name])
                continue
            levels, merges = self._build_levels(e, "BuildingLevel", "BuildTime", f"building {name}")
            if not levels:
                self.exclude(name, "No released levels.")
                continue
            if name == "Town Hall":
                counts = [1] * self.max_th
            else:
                counts = self.count_by_th(name, levels[0]["th"])
            if counts is None:
                self.exclude(self.name_of(e), "Not part of the Town Hall building limits.")
                continue
            self.align_unlock(levels, counts)
            kind = "wall" if r0.get("BuildingClass") == "Wall" else "building"
            group = "wall" if kind == "wall" else (
                "core" if name in CORE_BUILDINGS else BUILDING_CLASS_GROUP.get(r0.get("BuildingClass", ""), "other")
            )
            display = self.name_of(e)
            item = {
                "id": f"{kind}:{slug(display)}",
                "gid": to_int(r0.get("GlobalID")),
                "name": display,
                "internalName": name,
                "kind": kind,
                "group": group,
                "worker": "builder",
                "countByTH": counts,
                "levels": levels,
                "source": "buildings.csv",
            }
            caps = [
                {"level": to_int(r.get("BuildingLevel")) or i + 1, "maxInstances": to_int(r.get("AmountCanBeUpgraded"))}
                for i, r in enumerate(e.rows)
                if (to_int(r.get("AmountCanBeUpgraded")) or 0) > 0
            ]
            caps = [c for c in caps if c["level"] <= len(levels)]
            if caps:
                item["levelCaps"] = caps
            if any(lv.get("gemCost") for lv in levels):
                item.setdefault("notes", []).append("Building a new hut costs gems, which are not tracked.")
                for lv in levels:
                    lv.pop("gemCost", None)
            if r0.get("Hidden") == "TRUE":
                item.setdefault("notes", []).append("Hidden until triggered in battle.")
            for level, raw in merges.items():
                self._pending_merges.append((item, level, raw))
            self.items.append(item)
            if r0.get("GearUpBuilding"):
                self._gear_up(e, item)

    def _gear_up(self, e: Entity, source: dict) -> None:
        res = e.first.get("GearUpResource") or "Gold"
        bb_building = e.first.get("GearUpBuilding", "")
        bb_level = (to_int(e.first.get("GearUpLevelRequirement")) or 0) + 1  # stored 0-based (wiki-checked)
        for idx, row in enumerate(e.rows):
            cost = to_int(row.get("GearUpCost")) or 0
            if cost <= 0:
                continue
            src_level = to_int(row.get("BuildingLevel")) or idx + 1
            if src_level > len(source["levels"]):
                return
            th = source["levels"][src_level - 1]["th"]
            counts = self.count_by_th(f"{e.name}_gearup", th)
            if counts is None:
                self.warnings.append(f"Gear-up for {e.name} has no Town Hall count column; skipped")
                return
            bb_text = self.texts.get(self.buildings[bb_building].first.get("TID", ""), bb_building)
            self.items.append({
                "id": f"gearUp:{slug(source['name'])}",
                "name": f"{source['name']} gear-up",
                "internalName": f"{e.name} gear-up",
                "kind": "gearUp",
                "group": "gearUp",
                "worker": "builder",
                "countByTH": counts,
                "levels": [{
                    "level": 1,
                    "cost": {self.resource(res, 'gear-up'): cost},
                    "time": (to_int(row.get("GearUpTime")) or 0) * 60,  # stored in minutes (wiki-checked)
                    "th": th,
                }],
                "prereq": {"item": source["id"], "level": src_level},
                "notes": [f"Also needs the Builder Base {bb_text} at level {bb_level}."],
                "source": "buildings.csv (GearUp columns)",
            })
            return

    def build_traps(self) -> None:
        for e in self.traps:
            r0 = e.first
            if r0.get("VillageType") not in ("", "0"):
                continue
            if r0.get("Disabled") == "TRUE":
                continue
            if r0.get("EnabledByCalendar") == "TRUE":
                self.exclude(self.texts.get(r0.get("TID", ""), e.name), "Event trap (temporary).", e.name)
                continue
            levels, _ = self._build_levels(e, "Level", "BuildTime", f"trap {e.name}")
            counts = self.count_by_th(e.name, levels[0]["th"]) if levels else None
            if not levels or counts is None:
                self.exclude(e.name, "No released levels or no Town Hall limit.")
                continue
            self.align_unlock(levels, counts)
            display = self.name_of(e)
            self.items.append({
                "id": f"trap:{slug(display)}",
                "gid": to_int(r0.get("GlobalID")),
                "name": display,
                "internalName": e.name,
                "kind": "trap",
                "group": "trap",
                "worker": "builder",
                "countByTH": counts,
                "levels": levels,
                "source": "traps.csv",
            })

    def resolve_merges(self) -> None:
        by_internal = {i["internalName"]: i for i in self.items if i["kind"] in ("building", "wall")}
        for item, level, raw in self._pending_merges:
            consumes = []
            for part in raw.split(";"):
                name, lvl, geared = (part.split(":") + ["0", "0"])[:3]
                src = by_internal.get(name)
                if src is None:
                    raise BuildError(f"Merge source {name!r} for {item['name']} not found")
                consumes.append({"item": src["id"], "level": int(lvl), "gearedUp": geared == "1"})
            item["levels"][level - 1]["consumes"] = consumes

    # ---------------------------------------------------------------- research items
    def _research_levels(self, e: Entity, *, unlock_fac: str, unlock_level: int, req_fac: str,
                         req_col: str, time_fn, cost_col: str = "UpgradeCost",
                         res_col: str = "UpgradeResource", extra_unlock_th: int = 1) -> list[dict] | None:
        """Convention: row N holds the cost/time for N→N+1 and the facility level required for N."""
        rows = e.rows
        # Level 1 is unlocked by the production building only. Row 1's Laboratory column is a placeholder
        # (Barbarian lists Lab 1 but is trainable at TH1 before a Laboratory exists).
        unlock_th = self.fac_th(unlock_fac, unlock_level)
        if unlock_th is None:
            return None
        unlock_th = max(unlock_th, extra_unlock_th)
        levels = [{"level": 1, "cost": {}, "time": 0, "th": unlock_th,
                   "req": {"facility": unlock_fac, "level": unlock_level}}]
        res = None
        res_by_row = []
        for row in rows:
            if row.get(res_col):
                res = row[res_col]
            res_by_row.append(res)
        for k in range(2, len(rows) + 1):
            prev, cur = rows[k - 2], rows[k - 1]
            cost_v = to_int(prev.get(cost_col))
            req = to_int(cur.get(req_col))
            if cost_v is None or req is None:
                break  # not released
            th = self.fac_th(req_fac, req)
            if th is None:
                break  # facility level does not exist yet
            levels.append({
                "level": k,
                "cost": {self.resource(res_by_row[k - 2] or "", e.name): cost_v} if cost_v > 0 else {},
                "time": time_fn(prev),
                "th": max(unlock_th, th),
                "req": {"facility": req_fac, "level": req},
            })
        return levels

    @staticmethod
    def _hm(row: dict[str, str]) -> int:
        return (to_int(row.get("UpgradeTimeH")) or 0) * 3600 + (to_int(row.get("UpgradeTimeM")) or 0) * 60

    def build_troops(self) -> None:
        for e in self.characters:
            r0 = e.first
            if r0.get("VillageType") not in ("", "0"):
                continue
            prod = r0.get("ProductionBuilding", "")
            fac = PRODUCTION_FACILITY.get(prod)
            if fac is None or fac not in TROOP_GROUP:
                continue
            if r0.get("DisableProduction") == "TRUE" or r0.get("Deprecated") == "TRUE":
                continue
            if e.name.startswith(("Unused", "Prototype")):
                continue
            label = self.texts.get(r0.get("TID", ""), e.name)
            if r0.get("EnabledByCalendar") == "TRUE":
                self.exclude(label, "Event troop (temporary, no permanent upgrades).", e.name)
                continue
            if r0.get("EnabledBySuperLicence") == "TRUE":
                continue  # listed separately as super troops
            unlock_level = to_int(r0.get("BarrackLevel")) or 1
            levels = self._research_levels(
                e, unlock_fac=fac, unlock_level=unlock_level, req_fac="laboratory",
                req_col="LaboratoryLevel", time_fn=self._hm,
            )
            if not levels:
                self.exclude(label, "Not released yet.")
                continue
            kind, group = TROOP_GROUP[fac]
            display = self.name_of(e)
            self.items.append({
                "id": f"{kind}:{slug(display)}",
                "gid": to_int(r0.get("GlobalID")),
                "name": display,
                "internalName": e.name,
                "kind": kind,
                "group": group,
                "worker": "laboratory",
                "countByTH": self._unit_counts(levels),
                "levels": levels,
                "source": "characters.csv",
            })

    def build_spells(self) -> None:
        for e in self.spells:
            r0 = e.first
            if r0.get("VillageType") not in ("", "0") or r0.get("DisableProduction") == "TRUE":
                continue
            fac = PRODUCTION_FACILITY.get(r0.get("ProductionBuilding", ""))
            if fac not in SPELL_GROUP:
                continue
            label = self.texts.get(r0.get("TID", ""), e.name)
            if r0.get("EnabledByCalendar") == "TRUE":
                self.exclude(label, "Event spell (temporary, no permanent upgrades).", e.name)
                continue
            levels = self._research_levels(
                e, unlock_fac=fac, unlock_level=to_int(r0.get("SpellForgeLevel")) or 1,
                req_fac="laboratory", req_col="LaboratoryLevel", time_fn=self._hm,
            )
            if not levels:
                self.exclude(label, "Not released yet.")
                continue
            display = self.name_of(e)
            self.items.append({
                "id": f"spell:{slug(display)}",
                "gid": to_int(r0.get("GlobalID")),
                "name": display,
                "internalName": e.name,
                "kind": "spell",
                "group": SPELL_GROUP[fac],
                "worker": "laboratory",
                "countByTH": self._unit_counts(levels),
                "levels": levels,
                "source": "spells.csv",
            })

    def build_heroes(self) -> None:
        self.hero_ids: dict[str, str] = {}
        for e in self.heroes:
            r0 = e.first
            if r0.get("VillageType") not in ("", "0"):
                continue
            rows = e.rows
            levels = []
            res = None
            res_by_row = []
            for row in rows:
                if row.get("UpgradeResource"):
                    res = row["UpgradeResource"]
                res_by_row.append(res)
            for k in range(1, len(rows) + 1):
                cur = rows[k - 1]
                th = to_int(cur.get("RequiredTownHallLevel"))
                hall = to_int(cur.get("RequiredHeroTavernLevel"))
                if th is None or hall is None:
                    break
                hall_th = self.fac_th("heroHall", hall)
                if hall_th is None:
                    break
                entry = {"level": k, "cost": {}, "time": 0, "th": max(th, hall_th),
                         "req": {"facility": "heroHall", "level": hall}}
                if k > 1:
                    prev = rows[k - 2]
                    cost_v = to_int(prev.get("UpgradeCost"))
                    if cost_v is None:
                        break
                    entry["cost"] = {self.resource(res_by_row[k - 2] or "", e.name): cost_v}
                    entry["time"] = (to_int(prev.get("UpgradeTimeH")) or 0) * 3600
                levels.append(entry)
            display = self.name_of(e)
            item_id = f"hero:{slug(display)}"
            self.hero_ids[e.name] = item_id
            self.items.append({
                "id": item_id,
                "gid": to_int(r0.get("GlobalID")),
                "name": display,
                "internalName": e.name,
                "kind": "hero",
                "group": "hero",
                "worker": "builder",
                "countByTH": self._unit_counts(levels),
                "levels": levels,
                "source": "heroes.csv",
            })

    def build_pets(self) -> None:
        for e in self.pets:
            r0 = e.first
            if r0.get("Deprecated") == "TRUE":
                continue
            if e.name in EXCLUDED_PETS:
                continue
            levels = self._research_levels(
                e, unlock_fac="petHouse", unlock_level=to_int(r0.get("LaboratoryLevel")) or 1,
                req_fac="petHouse", req_col="LaboratoryLevel", time_fn=self._hm,
            )
            if not levels:
                self.exclude(self.texts.get(r0.get("TID", ""), e.name), "Not released yet.")
                continue
            display = self.name_of(e)
            self.items.append({
                "id": f"pet:{slug(display)}",
                "gid": to_int(r0.get("GlobalID")),
                "name": display,
                "internalName": e.name,
                "kind": "pet",
                "group": "pet",
                "worker": "petHouse",
                "countByTH": self._unit_counts(levels),
                "levels": levels,
                "source": "pets.csv",
            })

    def build_equipment(self) -> None:
        hero_items = {i["internalName"]: i for i in self.items if i["kind"] == "hero"}
        for e in self.equipment:
            r0 = e.first
            if r0.get("Deprecated") == "TRUE":
                continue
            hero_name = r0.get("AllowedCharacters", "").strip(";").split(";")[0]
            hero = hero_items.get(hero_name)
            if hero is None:
                self.errors.append(f"Equipment {e.name}: unknown hero {hero_name!r}")
                continue
            hero_th = hero["levels"][0]["th"]
            rows = e.rows
            levels = []
            for k in range(1, len(rows) + 1):
                cur = rows[k - 1]
                bs = to_int(cur.get("RequiredBlacksmithLevel"))
                if bs is None:
                    break
                bs_th = self.fac_th("blacksmith", bs)
                if bs_th is None:
                    break
                entry = {"level": k, "cost": {}, "time": 0, "th": max(hero_th, bs_th),
                         "req": {"facility": "blacksmith", "level": bs}}
                if k > 1:
                    prev = rows[k - 2]
                    names = [s.strip() for s in prev.get("UpgradeResources", "").split(";") if s.strip()]
                    values = [s.strip() for s in prev.get("UpgradeCosts", "").split(";") if s.strip()]
                    if not names or len(names) != len(values):
                        break  # not released
                    entry["cost"] = {self.resource(n, e.name): int(v) for n, v in zip(names, values)}
                levels.append(entry)
            if not levels:
                continue
            display = self.name_of(e)
            rarity = (r0.get("Rarity") or "COMMON").lower()
            self.items.append({
                "id": f"equipment:{slug(display)}",
                "name": display,
                "internalName": e.name,
                "kind": "equipment",
                "group": "equipment",
                "worker": "blacksmith",
                "countByTH": self._unit_counts(levels),
                "levels": levels,
                "hero": hero["id"],
                "rarity": rarity,
                "claimable": r0.get("Claimable") == "TRUE",
                "source": "character_items.csv",
            })

    def build_guardians(self) -> None:
        if self.guardian_unlock_th is None:
            return
        for e in self.guardians:
            r0 = e.first
            if r0.get("Deprecated") == "TRUE":
                continue
            upg = self.upgrade_data.get(r0.get("UpgradeData", ""))
            if upg is None:
                self.errors.append(f"Guardian {e.name}: upgrade data {r0.get('UpgradeData')!r} missing")
                continue
            by_level = {to_int(r.get("UpgradeLevel")): r for r in upg.rows}
            res = upg.first.get("UpgradeResource")
            levels = [{"level": 1, "cost": {}, "time": 0, "th": self.guardian_unlock_th}]
            for k in range(2, len(e.rows) + 1):
                row = by_level.get(k - 1)
                if row is None:
                    break
                th = to_int(row.get("RequiredTownHallLevel")) or self.guardian_unlock_th
                levels.append({
                    "level": k,
                    "cost": {self.resource(res or "", e.name): to_int(row.get("UpgradeCost")) or 0},
                    "time": (
                        (to_int(row.get("UpgradeTimeDays")) or 0) * 86400
                        + (to_int(row.get("UpgradeTimeHours")) or 0) * 3600
                        + (to_int(row.get("UpgradeTimeMinutes")) or 0) * 60
                        + (to_int(row.get("UpgradeTimeSeconds")) or 0)
                    ),
                    "th": max(self.guardian_unlock_th, th),
                })
            display = self.name_of(e)
            self.items.append({
                "id": f"guardian:{slug(display)}",
                "name": display,
                "internalName": e.name,
                "kind": "guardian",
                "group": "guardian",
                "worker": "builder",
                "countByTH": self._unit_counts(levels),
                "levels": levels,
                "source": "guardians.csv + upgrade_data.csv",
            })

    def build_super_troops(self) -> list[dict]:
        by_internal = {i["internalName"]: i for i in self.items if i["kind"] == "troop"}
        chars = {c.name: c for c in self.characters}
        out = []
        for e in self.super_licences:
            r0 = e.first
            base = by_internal.get(r0.get("Original", ""))
            sup = chars.get(r0.get("Replacement", ""))
            if base is None or sup is None:
                self.warnings.append(f"Super troop {e.name}: base or replacement not found")
                continue
            name = self.name_of(sup)
            out.append({
                "id": f"superTroop:{slug(name)}",
                "name": name,
                "baseItem": base["id"],
                "minBaseLevel": to_int(r0.get("MinOriginalLevel")),
                "boostCost": {self.resource(r0.get("Resource", ""), e.name): to_int(r0.get("ResourceCost"))},
                "boostHours": to_int(r0.get("DurationH")),
            })
        return out

    def _unit_counts(self, levels: list[dict]) -> list[int]:
        first = levels[0]["th"]
        return [1 if (t + 1) >= first else 0 for t in range(self.max_th)]

    # ---------------------------------------------------------------- validation
    def validate(self) -> None:
        ids = set()
        for item in self.items:
            ctx = item["id"]
            if ctx in ids:
                self.errors.append(f"Duplicate id {ctx}")
            ids.add(ctx)
            if not item["name"] or item["name"].startswith("TID_"):
                self.errors.append(f"{ctx}: missing display name")
            if len(item["countByTH"]) != self.max_th:
                self.errors.append(f"{ctx}: countByTH has {len(item['countByTH'])} entries")
            prev_th = 0
            for i, lv in enumerate(item["levels"]):
                if lv["level"] != i + 1:
                    self.errors.append(f"{ctx}: level numbering broken at index {i}")
                if not (1 <= lv["th"] <= self.max_th):
                    self.errors.append(f"{ctx} L{lv['level']}: TH {lv['th']} out of range")
                if lv["th"] < prev_th and item["id"] != "building:town-hall":
                    self.errors.append(f"{ctx} L{lv['level']}: TH requirement decreases")
                prev_th = lv["th"]
                for k, v in lv["cost"].items():
                    if not isinstance(v, int) or v < 0:
                        self.errors.append(f"{ctx} L{lv['level']}: bad cost {k}={v}")
                if lv["time"] < 0:
                    self.errors.append(f"{ctx} L{lv['level']}: negative time")
                if i > 0 and not lv["cost"] and item["kind"] not in ("building", "wall", "trap"):
                    self.errors.append(f"{ctx} L{lv['level']}: released level without a cost")
                for c in lv.get("consumes", []):
                    if c["item"] not in ids and not any(x["id"] == c["item"] for x in self.items):
                        self.errors.append(f"{ctx}: merge source {c['item']} unknown")
            first_unlock = next((t for t, c in enumerate(item["countByTH"]) if c > 0), None)
            if first_unlock is not None and first_unlock + 1 < item["levels"][0]["th"]:
                self.errors.append(f"{ctx}: available at TH{first_unlock + 1} before its level 1 (TH{item['levels'][0]['th']})")

    # ---------------------------------------------------------------- run
    def build(self) -> dict:
        self.build_buildings()
        self.build_traps()
        self.resolve_merges()
        self.build_troops()
        self.build_spells()
        self.build_heroes()
        self.build_pets()
        self.build_equipment()
        self.build_guardians()
        supers = self.build_super_troops()
        self.validate()
        if self.errors:
            raise BuildError("Validation failed:\n  " + "\n  ".join(self.errors))
        now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
        base_url = self.store.url("")
        return {
            "meta": {
                "schemaVersion": SCHEMA_VERSION,
                "game": {"version": self.fp.get("version"), "fingerprint": self.fp.get("sha")},
                "maxTownHall": self.max_th,
                "generatedAt": now,
                "sources": [{
                    "id": "game-files",
                    "name": "Official Clash of Clans game data files (Supercell asset CDN)",
                    "url": base_url,
                    "role": "primary: every cost, time, requirement and building count",
                    "retrievedAt": now,
                }],
                "excluded": sorted(self.excluded, key=lambda x: x["name"]),
                "notes": NOTES,
                "warnings": self.warnings,
            },
            "facilities": self.facilities,
            "items": self.items,
            "superTroops": supers,
        }


def summarize(data: dict) -> str:
    max_th = data["meta"]["maxTownHall"]
    lines = [f"Game {data['meta']['game']['version']} ({data['meta']['game']['fingerprint']}), max TH{max_th}"]
    kinds: dict[str, int] = {}
    for item in data["items"]:
        kinds[item["kind"]] = kinds.get(item["kind"], 0) + 1
    lines.append("Items: " + ", ".join(f"{k}={v}" for k, v in sorted(kinds.items())))
    lines.append(f"Levels: {sum(len(i['levels']) for i in data['items'])}")
    lines.append(f"Excluded: {len(data['meta']['excluded'])}; warnings: {len(data['meta']['warnings'])}")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fingerprint", help="game data sha to build")
    ap.add_argument("--fingerprint-from-npm", action="store_true",
                    help="discover the newest sha from the latest clashofclans.js release")
    ap.add_argument("--offline", action="store_true", help="use only the local cache")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = ap.parse_args(argv)

    fingerprint = args.fingerprint
    if args.fingerprint_from_npm:
        fingerprint, pkg_version = fingerprint_from_npm()
        print(f"Newest fingerprint from clashofclans.js {pkg_version}: {fingerprint}")
    if not fingerprint and args.out.exists():
        fingerprint = json.loads(args.out.read_text())["meta"]["game"]["fingerprint"]
        print(f"Rebuilding current fingerprint {fingerprint}")
    if not fingerprint:
        ap.error("no fingerprint: pass --fingerprint or --fingerprint-from-npm")

    store = AssetStore(fingerprint, env_cache_dir(), offline=args.offline)
    try:
        data = GameDataBuilder(store).build()
    except BuildError as exc:
        print(f"BUILD FAILED: {exc}", file=sys.stderr)
        return 1
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(summarize(data))
    print(f"Wrote {args.out} ({args.out.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
