"""Offline tests for the data pipeline (run: python3 -m unittest discover tests)."""

from __future__ import annotations

import lzma
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_data import GameDataBuilder, seconds, slug, to_int  # noqa: E402
from coc_csv import Entity, decode_asset, parse_csv_text  # noqa: E402
from verify_wiki import apply_known, level_rows, parse_duration, parse_int  # noqa: E402


def game_encode(plain: bytes, signed: bool = True) -> bytes:
    """Encode like the game CDN: LZMA alone with a 4-byte size field, optionally signed."""
    std = lzma.compress(plain, format=lzma.FORMAT_ALONE)
    body = std[:9] + std[13:]  # drop the 4 high bytes of the 8-byte size
    return (b"Sig:" + b"\x00" * 64 + body) if signed else body


class DecodeTests(unittest.TestCase):
    def test_signed_lzma_round_trip(self):
        plain = '"Name","Level"\n"String","int"\n"Cannon","1"\n'.encode()
        self.assertEqual(decode_asset(game_encode(plain)), plain)

    def test_unsigned_lzma(self):
        plain = b'"Name"\n"String"\n"A"\n'
        self.assertEqual(decode_asset(game_encode(plain, signed=False)), plain)

    def test_plain_text_passthrough(self):
        plain = b'"Name"\n"String"\n'
        self.assertEqual(decode_asset(plain), plain)


class CsvTests(unittest.TestCase):
    def test_rows_grouped_by_name(self):
        text = '"Name","Level","Cost"\n"String","int","int"\n"Cannon","1","250"\n"","2","1000"\n"Mortar","1","8000"\n'
        _, ents = parse_csv_text(text)
        self.assertEqual([e.name for e in ents], ["Cannon", "Mortar"])
        self.assertEqual([r["Cost"] for r in ents[0].rows], ["250", "1000"])

    def test_helpers(self):
        self.assertEqual(to_int(""), None)
        self.assertEqual(to_int(" 12 "), 12)
        self.assertEqual(slug("Builder's Hut"), "builders-hut")
        self.assertEqual(slug("L.A.S.S.I"), "lassi")
        self.assertEqual(seconds({"BuildTimeD": "1", "BuildTimeH": "2", "BuildTimeM": "3", "BuildTimeS": "4"}, "BuildTime"),
                         86400 + 7200 + 180 + 4)


def bare_builder() -> GameDataBuilder:
    b = GameDataBuilder.__new__(GameDataBuilder)
    b.facilities = {"laboratory": [3, 4, 5], "barracks": [1, 1, 2], "petHouse": [14, 14, 15]}
    b.warnings, b.errors, b.excluded = [], [], []
    b.max_th = 19
    b.th_counts = {"Spring Trap": [0, 0, 0, 2] + [2] * 15}
    return b


class ConventionTests(unittest.TestCase):
    def test_research_row_n_costs_n_to_n_plus_1(self):
        """characters.csv: row N holds cost N→N+1 and the Lab level needed FOR level N."""
        e = Entity("Archer", [
            {"LaboratoryLevel": "1", "UpgradeCost": "10000", "UpgradeTimeH": "1", "UpgradeResource": "Elixir"},
            {"LaboratoryLevel": "2", "UpgradeCost": "50000", "UpgradeTimeH": "2", "UpgradeResource": ""},
            {"LaboratoryLevel": "3", "UpgradeCost": "", "UpgradeTimeH": "", "UpgradeResource": ""},
        ])
        b = bare_builder()
        levels = b._research_levels(e, unlock_fac="barracks", unlock_level=2, req_fac="laboratory",
                                    req_col="LaboratoryLevel", time_fn=GameDataBuilder._hm)
        self.assertEqual([lv["level"] for lv in levels], [1, 2, 3])
        self.assertEqual(levels[0], {"level": 1, "cost": {}, "time": 0, "th": 1,
                                     "req": {"facility": "barracks", "level": 2}})
        self.assertEqual(levels[1]["cost"], {"elixir": 10000})   # from row 1
        self.assertEqual(levels[1]["time"], 3600)
        self.assertEqual(levels[1]["req"], {"facility": "laboratory", "level": 2})  # from row 2
        self.assertEqual(levels[1]["th"], 4)                      # Lab 2 needs TH4
        self.assertEqual(levels[2]["cost"], {"elixir": 50000})
        self.assertEqual(levels[2]["th"], 5)

    def test_research_stops_at_missing_facility_level(self):
        e = Entity("X", [
            {"LaboratoryLevel": "1", "UpgradeCost": "1", "UpgradeResource": "Elixir"},
            {"LaboratoryLevel": "9", "UpgradeCost": "", "UpgradeResource": ""},   # Lab 9 does not exist
        ])
        levels = bare_builder()._research_levels(e, unlock_fac="barracks", unlock_level=1, req_fac="laboratory",
                                                 req_col="LaboratoryLevel", time_fn=GameDataBuilder._hm)
        self.assertEqual(len(levels), 1)

    def test_blank_building_th_inherits_previous(self):
        b = bare_builder()
        e = Entity("Firecracker Tower", [
            {"BuildingLevel": "1", "BuildResource": "Gold", "BuildCost": "31000000", "TownHallLevel": "19",
             "BuildTimeD": "14", "BuildTimeH": "12"},
            {"BuildingLevel": "2", "BuildResource": "", "BuildCost": "32000000", "TownHallLevel": "",
             "BuildTimeD": "15"},
        ])
        levels, _ = b._build_levels(e, "BuildingLevel", "BuildTime", "test")
        self.assertEqual([(lv["level"], lv["th"], lv["cost"]["gold"]) for lv in levels],
                         [(1, 19, 31000000), (2, 19, 32000000)])
        self.assertEqual(len(b.warnings), 1)

    def test_resource_carries_forward_and_alt_cost(self):
        b = bare_builder()
        e = Entity("Wall", [
            {"BuildingLevel": "1", "BuildResource": "Gold", "BuildCost": "0", "TownHallLevel": "2"},
            {"BuildingLevel": "2", "BuildResource": "", "BuildCost": "1000", "TownHallLevel": "2"},
            {"BuildingLevel": "3", "BuildResource": "", "BuildCost": "5000", "TownHallLevel": "3",
             "AltBuildResource": "Elixir"},
        ])
        levels, _ = b._build_levels(e, "BuildingLevel", "BuildTime", "test")
        self.assertEqual(levels[0]["cost"], {})
        self.assertEqual(levels[1]["cost"], {"gold": 1000})
        self.assertEqual(levels[2]["altCost"], {"elixir": 5000})

    def test_unlock_aligned_to_first_th_with_a_slot(self):
        levels = [{"level": 1, "th": 1}, {"level": 2, "th": 7}]
        GameDataBuilder.align_unlock(levels, bare_builder().th_counts["Spring Trap"])
        self.assertEqual(levels[0]["th"], 4)


class WikiParserTests(unittest.TestCase):
    TABLE = """
    <table class="wikitable"><tr><th>Level</th><th>Research Cost</th><th>Research Time</th>
    <th>Laboratory Level Required</th></tr>
    <tr><td>1</td><td>N/A</td><td>N/A</td><td>N/A</td></tr>
    <tr><td>2</td><td>10,000</td><td>1d 12h</td><td rowspan="2">3</td></tr>
    <tr><td>3</td><td>20,000</td><td>2d</td></tr></table>
    <table class="wikitable"><tr><th>Level</th><th>Town Hall Level Required</th></tr>
    <tr><td>3</td><td>99</td></tr></table>"""

    def test_rowspan_and_stat_only_tables(self):
        rows = level_rows(self.TABLE)
        self.assertEqual(rows[2], {"cost": 10000, "time": 129600, "laboratory": 3})
        self.assertEqual(rows[3], {"cost": 20000, "time": 172800, "laboratory": 3})  # rowspan filled
        self.assertNotIn("th", rows[3])  # the stat-only table is ignored

    def test_single_level_table_without_level_column(self):
        html = ("<table><tr><th>Hitpoints</th><th>Build Cost</th><th>Build Time</th>"
                "<th>Town Hall Level Required</th></tr><tr><td>800</td><td>1,000,000</td><td>N/A</td>"
                "<td>9</td></tr></table>")
        self.assertEqual(level_rows(html, single_level=True)[1], {"cost": 1000000, "th": 9})
        self.assertEqual(level_rows(html), {})

    def test_value_parsers(self):
        self.assertEqual(parse_duration("14d 12h"), 1252800)
        self.assertEqual(parse_duration("N/A"), None)
        self.assertEqual(parse_int("1,234,567"), 1234567)
        self.assertEqual(parse_int("N/A"), None)

    def test_known_difference_only_applies_to_same_game_value(self):
        known = {"x|L2|cost": {"game": 5, "explanation": "ok"}}
        res = apply_known("x", {"status": "mismatch", "mismatches": [
            {"level": 2, "field": "cost", "game": 5, "wiki": 6}]}, known)
        self.assertEqual(res["status"], "explained")
        res = apply_known("x", {"status": "mismatch", "mismatches": [
            {"level": 2, "field": "cost", "game": 7, "wiki": 6}]}, known)
        self.assertEqual(res["status"], "mismatch")


if __name__ == "__main__":
    unittest.main()
