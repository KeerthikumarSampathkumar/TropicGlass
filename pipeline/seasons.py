"""Three-month seasons.

NOAA's convention, used throughout: a season belongs to the year of its middle
month. So DJF 1998 is December 1997 to February 1998, and NDJ 1998 is November
1998 to January 1999.
"""
from __future__ import annotations

from calendar import monthrange

SEASONS = ("DJF", "JFM", "FMA", "MAM", "AMJ", "MJJ", "JJA", "JAS", "ASO", "SON", "OND", "NDJ")


def months(season: str, year: int) -> list[str]:
    """The three 'YYYY-MM' months, crossing the year end where needed."""
    centre = year * 12 + SEASONS.index(season)
    return [f"{m // 12}-{m % 12 + 1:02d}" for m in (centre - 1, centre, centre + 1)]


def days(month: str) -> int:
    return monthrange(int(month[:4]), int(month[5:]))[1]


def aggregate(series: dict[str, float], wanted: list[str], kind: str) -> float | None:
    """Combine months: day-weighted mean for 'temp', total mm for 'rain', plain
    mean for 'index'. None if any month is missing: gaps are never filled."""
    if any(m not in series for m in wanted):
        return None
    if kind == "index":
        return sum(series[m] for m in wanted) / len(wanted)
    total = sum(series[m] * days(m) for m in wanted)
    return total if kind == "rain" else total / sum(days(m) for m in wanted)


def seasonal(series: dict[str, float], season: str, kind: str) -> dict[int, float]:
    if not series:
        return {}
    first, last = int(min(series)[:4]), int(max(series)[:4])
    values = {y: aggregate(series, months(season, y), kind) for y in range(first, last + 1)}
    return {y: v for y, v in values.items() if v is not None}


def annual(series: dict[str, float], kind: str) -> dict[int, float]:
    if not series:
        return {}
    first, last = int(min(series)[:4]), int(max(series)[:4])
    values = {y: aggregate(series, [f"{y}-{m:02d}" for m in range(1, 13)], kind) for y in range(first, last + 1)}
    return {y: v for y, v in values.items() if v is not None}
