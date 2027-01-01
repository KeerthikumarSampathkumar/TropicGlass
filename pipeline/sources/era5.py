"""ERA5 through Open-Meteo: a second, separately produced record to check the first."""
from __future__ import annotations

from calendar import monthrange
from collections import defaultdict

from .. import http
from ..store import BadData

START = 1981


def parse(payload: dict) -> tuple[dict, str]:
    """Daily values to monthly means. A month with any missing day is left out.

    Rainfall is stored as mm/day, to match NASA POWER.
    """
    try:
        d, units = payload["daily"], payload["daily_units"]
        days, temps, rains = d["time"], d["temperature_2m_mean"], d["precipitation_sum"]
        if (units["temperature_2m_mean"], units["precipitation_sum"]) != ("°C", "mm"):
            raise BadData(f"ERA5: unexpected units {units}")
    except KeyError as e:
        raise BadData(f"ERA5: unexpected response, missing {e}") from e
    months = {"temp": defaultdict(list), "rain": defaultdict(list)}
    for day, t, r in zip(days, temps, rains, strict=True):
        if t is not None:
            months["temp"][day[:7]].append(t)
        if r is not None:
            months["rain"][day[:7]].append(r)
    data = {
        name: {m: round(sum(v) / len(v), 3) for m, v in sorted(by.items())
               if len(v) == monthrange(int(m[:4]), int(m[5:]))[1]}
        for name, by in months.items()
    }
    if not data["temp"] or not data["rain"]:
        raise BadData("ERA5: no complete months")
    return data, min(max(data["temp"]), max(data["rain"]))


def fetch(base: str, city: dict, end_year: int, start: str = f"{START}-01"):
    r = http.get(base, dict(latitude=city["lat"], longitude=city["lon"], start_date=f"{start}-01",
                            end_date=f"{end_year}-12-31", daily="temperature_2m_mean,precipitation_sum",
                            timezone="GMT", models="era5"), timeout=180)
    return parse(r.json())
