"""NASA POWER monthly temperature and rainfall for one point."""
from __future__ import annotations

from datetime import date

import requests

from .. import http
from ..store import BadData

START = 1981
MAX_RAIN = 200  # mm a day, over a whole month
MAX_ABSURD = 6  # months


def parse(payload: dict) -> tuple[dict, str, dict]:
    """Return ({'temp': {...}, 'rain': {...}}, last month, details).

    Temperature is °C. Rainfall is converted later, from mm/day to a total.
    Fill values become absent months: they are never replaced with a guess.
    """
    try:
        params, units = payload["properties"]["parameter"], payload["parameters"]
        fill = float(payload["header"]["fill_value"])
        coords = payload["geometry"]["coordinates"]
        raw = {"temp": params["T2M"], "rain": params["PRECTOTCORR"]}
        t_unit, r_unit = units["T2M"]["units"], units["PRECTOTCORR"]["units"]
    except (KeyError, TypeError) as e:
        raise BadData(f"NASA POWER: unexpected response, missing {e}") from e
    if t_unit != "C" or r_unit != "mm/day":
        raise BadData(f"NASA POWER: unexpected units {t_unit}, {r_unit}")
    data = {}
    for name, series in raw.items():
        data[name] = {
            f"{k[:4]}-{k[4:]}": float(v)
            for k, v in sorted(series.items())
            if k[4:] != "13" and float(v) != fill and float(v) > -900  # month 13 is the annual mean
        }
    if not data["temp"] or not data["rain"]:
        raise BadData("NASA POWER: no usable months")
    # One absurd month is left out. Many mean the answer as a whole cannot be trusted.
    absurd = [m for m, v in data["rain"].items() if not 0 <= v < MAX_RAIN]
    if any(abs(v) > 70 for v in data["temp"].values()) or len(absurd) > MAX_ABSURD:
        raise BadData(f"NASA POWER: implausible values, such as rain in {absurd[:3]}")
    for m in absurd:
        del data["rain"][m]
    details = {
        "api_version": payload["header"].get("api", {}).get("version"),
        "cell_elevation_m": coords[2] if len(coords) > 2 else None,
    }
    return data, min(max(data["temp"]), max(data["rain"])), details


def fetch(base: str, city: dict, today: date | None = None):
    """Ask for this year so far, then fall back: NASA may not offer an unfinished year yet."""
    year = (today or date.today()).year
    for end in (year, year - 1, year - 2):
        try:
            r = http.get(base, dict(parameters="T2M,PRECTOTCORR", community="AG", format="JSON",
                                    latitude=city["lat"], longitude=city["lon"], start=START, end=end))
            return parse(r.json())
        except (requests.HTTPError, BadData) as e:
            refused = isinstance(e, BadData) or e.response.status_code in (400, 422)
            if end == year - 2 or not refused or (isinstance(e, BadData) and end < year):
                raise
    raise AssertionError("unreachable")
