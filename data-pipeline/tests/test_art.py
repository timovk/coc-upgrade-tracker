"""Offline tests for the artwork script and the committed art manifest."""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fetch_art import ITEM_FILES, RES_FILES, art_path, standard_files  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "public"


class RuleTests(unittest.TestCase):
    def test_art_paths(self):
        self.assertEqual(art_path("item:building:cannon"), "art/item/building-cannon.webp")
        self.assertEqual(art_path("th:15"), "art/th/15.webp")
        self.assertEqual(art_path("res:darkElixir"), "art/res/darkElixir.webp")
        with self.assertRaises(ValueError):
            art_path("misc:x")

    def test_standard_files_per_kind(self):
        cannon = {"name": "Cannon", "kind": "building", "levels": [{}] * 3}
        self.assertEqual(standard_files(cannon), ["Cannon3.png", "Cannon2.png", "Cannon1.png"])
        pekka = {"name": "P.E.K.K.A", "kind": "troop", "levels": [{}]}
        self.assertEqual(standard_files(pekka), ["Avatar_P.E.K.K.A.png"])
        king = {"name": "Barbarian King", "kind": "hero", "levels": [{}]}
        self.assertEqual(standard_files(king), ["Avatar_Hero_Barbarian_King.png"])
        bat = {"name": "Bat Spell", "kind": "spell", "levels": [{}]}
        self.assertEqual(standard_files(bat), ["Avatar_Bat_Spell.png", "Bat_Spell_info.png"])


class ManifestTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.manifest = json.loads((PUBLIC / "art" / "manifest.json").read_text())
        data = json.loads((PUBLIC / "data" / "game-data.json").read_text())
        cls.items = {i["id"] for i in data["items"]}
        cls.max_th = data["meta"]["maxTownHall"]

    def test_every_entry_has_a_file_and_a_source(self):
        for key, entry in self.manifest["art"].items():
            with self.subTest(key=key):
                self.assertEqual(entry["path"], art_path(key))
                self.assertTrue((PUBLIC / entry["path"]).is_file())
                self.assertTrue(entry["source"].startswith("https://clashofclans.fandom.com/"))
                self.assertTrue(entry["file"])

    def test_keys_refer_to_real_things(self):
        for key in list(self.manifest["art"]) + self.manifest["missing"]:
            group, _, name = key.partition(":")
            with self.subTest(key=key):
                if group == "item":
                    self.assertIn(name, self.items)
                elif group == "th":
                    self.assertTrue(1 <= int(name) <= self.max_th)
                else:
                    self.assertEqual(group, "res")
                    self.assertIn(name, RES_FILES)
        for iid in ITEM_FILES:
            self.assertIn(iid, self.items)

    def test_every_town_hall_and_most_items_have_art(self):
        art = self.manifest["art"]
        for n in range(1, self.max_th + 1):
            self.assertIn(f"th:{n}", art)
        covered = sum(1 for i in self.items if f"item:{i}" in art)
        self.assertGreaterEqual(covered / len(self.items), 0.95)
        self.assertIn("Fan Content Policy", self.manifest["notice"])


if __name__ == "__main__":
    unittest.main()
