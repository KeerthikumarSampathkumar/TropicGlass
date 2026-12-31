"""Other NOAA CPC climate indices, as {'YYYY-MM': value}."""
from __future__ import annotations

from ..store import BadData


def _check(out: dict[str, float], what: str) -> dict[str, float]:
    if len(out) < 240:
        raise BadData(f"{what}: only {len(out)} months found")
    if any(abs(v) > 10 for v in out.values()):
        raise BadData(f"{what}: implausible value")
    return dict(sorted(out.items()))


def parse_year_table(text: str) -> dict[str, float]:
    """NAO and AAO/SAM: one row per year, up to 12 values. The current year is short."""
    out = {}
    for ln in text.splitlines():
        parts = ln.split()
        if not parts or not parts[0].isdigit():
            continue
        if len(parts) > 13:
            raise BadData(f"index table: too many columns in {parts[0]}")
        for m, v in enumerate(parts[1:], 1):
            if float(v) > -99:
                out[f"{parts[0]}-{m:02d}"] = float(v)
    return _check(out, "index table")


def parse_dmi(text: str) -> dict[str, float]:
    """Dipole Mode Index: Year Month WTIO SETIO DMI."""
    out, header_ok = {}, False
    for ln in text.splitlines():
        parts = ln.split()
        if parts[:2] == ["Year", "Month"]:
            header_ok = parts[-1] == "DMI"
        elif len(parts) == 5 and parts[0].isdigit() and float(parts[4]) > -99:
            out[f"{parts[0]}-{int(parts[1]):02d}"] = float(parts[4])
    if not header_ok:
        raise BadData("DMI: unexpected header")
    return _check(out, "DMI")
