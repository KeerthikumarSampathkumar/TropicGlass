"""NOAA CPC ONI and RONI text files."""
from __future__ import annotations

from ..seasons import SEASONS
from ..store import BadData


def parse(text: str) -> list[dict]:
    """Parse 'SEAS YR [TOTAL] ANOM' rows. ONI has a TOTAL column, RONI does not."""
    lines = [ln.split() for ln in text.splitlines() if ln.strip()]
    if not lines or lines[0][:2] != ["SEAS", "YR"] or lines[0][-1] != "ANOM":
        raise BadData("ENSO index: unexpected header")
    width, rows = len(lines[0]), []
    for parts in lines[1:]:
        if len(parts) != width or parts[0] not in SEASONS:
            raise BadData(f"ENSO index: cannot read row {' '.join(parts)!r}")
        value = float(parts[-1])
        if abs(value) > 6:
            raise BadData(f"ENSO index: implausible value {value}")
        rows.append({"season": parts[0], "year": int(parts[1]), "value": value})
    order = [r["year"] * 12 + SEASONS.index(r["season"]) for r in rows]
    if not order or order != list(range(order[0], order[0] + len(order))):
        raise BadData("ENSO index: seasons are missing or out of order")
    return rows


def through(rows: list[dict]) -> str:
    """Centre month of the last season, as YYYY-MM."""
    return f"{rows[-1]['year']}-{SEASONS.index(rows[-1]['season']) + 1:02d}"
