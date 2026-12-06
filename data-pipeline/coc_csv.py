"""Download and decode Clash of Clans game data files.

The game ships its balance tables as CSV files on Supercell's asset CDN, addressed by a
content fingerprint (sha). Each file is:

    b"Sig:" + 64-byte signature  (optional)
    LZMA "alone" stream with a 4-byte (not 8-byte) uncompressed-size field

Only the Python standard library is used, so the pipeline runs anywhere Python 3.9+ exists.
"""

from __future__ import annotations

import csv
import io
import json
import lzma
import os
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

CDN = "https://game-assets.clashofclans.com"
USER_AGENT = "coc-upgrade-tracker-data-pipeline/1.0"


class DecodeError(Exception):
    pass


def decode_asset(data: bytes) -> bytes:
    """Return the plain bytes of a (possibly signed and compressed) game asset."""
    if data[:4] == b"Sig:":
        data = data[68:]
    if data[:4] == b"SCLZ":
        raise DecodeError("LZHAM-compressed asset: not supported by the standard library")
    if int.from_bytes(data[:4], "little") == 0xFD2FB528:
        raise DecodeError("Zstandard-compressed asset: not supported by the standard library")
    # Plain text (already decompressed)?
    if data[:1] in (b'"', b"N", b"T"):
        return data
    # LZMA alone: 5 bytes properties + 4 bytes size; the standard format expects an 8-byte size.
    # A 4-byte size of 0xFFFFFFFF means "unknown" (stream ends with a marker), so it must widen to
    # 0xFFFF_FFFF_FFFF_FFFF rather than to a 4 GB known size.
    pad = b"\xff" * 4 if data[5:9] == b"\xff" * 4 else b"\x00" * 4
    padded = data[:9] + pad + data[9:]
    try:
        return lzma.LZMADecompressor(format=lzma.FORMAT_ALONE).decompress(padded)
    except lzma.LZMAError as exc:  # pragma: no cover - surfaced to the caller
        raise DecodeError(f"LZMA decode failed: {exc}") from exc


def http_get(url: str, timeout: int = 120) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


@dataclass
class Entity:
    """One named entity in a game CSV (a building, a troop, ...) and its level rows."""

    name: str
    rows: list[dict[str, str]] = field(default_factory=list)

    @property
    def first(self) -> dict[str, str]:
        return self.rows[0]


def parse_csv_text(text: str) -> tuple[list[str], list[Entity]]:
    """Parse a game CSV: header row, type row, then rows grouped by a non-empty Name column."""
    rows = list(csv.reader(io.StringIO(text)))
    if len(rows) < 2:
        return [], []
    header = rows[0]
    entities: list[Entity] = []
    current: Entity | None = None
    for raw in rows[2:]:
        row = dict(zip(header, raw))
        name = row.get(header[0], "")
        if name:
            current = Entity(name=name)
            entities.append(current)
        if current is None:
            continue
        # Skip completely empty trailing rows.
        if not any(v for v in raw):
            continue
        current.rows.append(row)
    return header, entities


def parse_table(text: str) -> tuple[list[str], list[list[str]]]:
    rows = list(csv.reader(io.StringIO(text)))
    return rows[0], rows[2:]


class AssetStore:
    """Fetches assets for one fingerprint, with an on-disk cache of the decoded files."""

    def __init__(self, fingerprint: str, cache_dir: Path, offline: bool = False):
        self.fingerprint = fingerprint
        self.cache_dir = cache_dir / fingerprint
        self.offline = offline
        self.cache_dir.mkdir(parents=True, exist_ok=True)

    def url(self, path: str) -> str:
        return f"{CDN}/{self.fingerprint}/{path}"

    def fingerprint_json(self) -> dict:
        cached = self.cache_dir / "fingerprint.json"
        if cached.exists():
            return json.loads(cached.read_text())
        if self.offline:
            raise FileNotFoundError(cached)
        data = http_get(self.url("fingerprint.json"))
        info = json.loads(data)
        if info.get("sha") != self.fingerprint:
            raise ValueError(
                f"fingerprint.json reports sha {info.get('sha')!r}, expected {self.fingerprint!r}"
            )
        cached.write_bytes(data)
        return info

    def text(self, path: str) -> str:
        cached = self.cache_dir / path.replace("/", "__")
        if cached.exists():
            return cached.read_text(encoding="utf-8")
        if self.offline:
            raise FileNotFoundError(cached)
        decoded = decode_asset(http_get(self.url(path)))
        text = decoded.decode("utf-8")
        cached.write_text(text, encoding="utf-8")
        return text

    def entities(self, logic_name: str) -> list[Entity]:
        return parse_csv_text(self.text(f"logic/{logic_name}.csv"))[1]

    def texts(self) -> dict[str, str]:
        header, rows = parse_table(self.text("localization/texts.csv"))
        en = header.index("EN")
        return {r[0]: r[en] for r in rows if len(r) > en and r[0]}


def fingerprint_from_npm(package: str = "clashofclans.js") -> tuple[str, str]:
    """Discover the newest fingerprint from the latest clashofclans.js release.

    Returns (fingerprint, package_version). The package is published from the same game files
    after each game update. Only the sha is taken from it; all data comes from Supercell's CDN.
    """
    import tarfile

    meta = json.loads(http_get(f"https://registry.npmjs.org/{package}/latest"))
    tarball = http_get(meta["dist"]["tarball"])
    with tarfile.open(fileobj=io.BytesIO(tarball), mode="r:gz") as tar:
        member = tar.getmember("package/dist/util/units.json")
        units = json.load(tar.extractfile(member))  # type: ignore[arg-type]
    return units["fingerprint"], meta["version"]


def env_cache_dir() -> Path:
    return Path(os.environ.get("COC_DATA_CACHE", Path(__file__).parent / ".cache"))
