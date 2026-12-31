"""NOAA GHCN-Monthly version 4: real weather stations near each city.

Layouts are from NOAA's readme files. Temperature is the adjusted (QCF) set.
"""
from __future__ import annotations

import io
import math
import tarfile
import time

from .. import http
from ..seasons import days
from ..store import BadData

MAX_KM = 40
MAX_CANDIDATES = 8
MIN_MONTHS = 240  # 20 years since 1981
START = "1981-01"


def km(lat1, lon1, lat2, lon2) -> float:
    a, b = math.radians(lat1), math.radians(lat2)
    h = math.sin((b - a) / 2) ** 2 + math.cos(a) * math.cos(b) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def parse_inventory(text: str, name_at: tuple[int, int]) -> list[dict]:
    """Both inventories share their first columns. Names start in different places."""
    out = []
    for ln in text.splitlines():
        try:
            elev = float(ln[31:37])
            out.append(dict(id=ln[:11], lat=float(ln[12:20]), lon=float(ln[21:30]),
                            elevation_m=None if elev < -900 else elev, name=" ".join(ln[name_at[0]:name_at[1]].split())))
        except ValueError:
            continue
    if len(out) < 1000:
        raise BadData(f"GHCN inventory: only {len(out)} stations could be read")
    return out


def near(city: dict, stations: list[dict]) -> list[dict]:
    """The closest few stations, nearest first."""
    box = [s for s in stations if abs(s["lat"] - city["lat"]) < 0.5]
    found = [dict(s, km=round(km(city["lat"], city["lon"], s["lat"], s["lon"]), 1)) for s in box]
    return sorted((s for s in found if s["km"] <= MAX_KM), key=lambda s: s["km"])[:MAX_CANDIDATES]


def parse_rain(text: str) -> dict[str, float]:
    """One station's rainfall, in mm/day to match the other sources.

    Leaves out values that failed quality control and months missing over a day.
    """
    out = {}
    for ln in text.splitlines():
        p = [x.strip() for x in ln.split(",")]
        if len(p) < 11 or not (p[-6].isdigit() and len(p[-6]) == 6):
            continue
        month, value = f"{p[-6][:4]}-{p[-6][4:]}", int(p[-5])
        if month < START or p[-3] or p[-4] not in ("", "A") or value < -1:
            continue
        out[month] = round(max(value, 0) / 10 / days(month), 4)  # -1 is a trace: too little to measure
    return dict(sorted(out.items()))


def parse_temp_line(ln: str) -> dict[str, float]:
    out = {}
    for m in range(12):
        block = ln[19 + 8 * m : 27 + 8 * m]
        if len(block) < 5 or int(block[:5]) == -9999 or block[6:7] in ("M", "X"):
            continue
        out[f"{ln[11:15]}-{m + 1:02d}"] = int(block[:5]) / 100
    return out


def read_temps(archive: bytes, cities: list[dict]) -> dict[str, list[dict]]:
    """Candidate stations with their temperatures, for each city."""
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tar:
        members = {m.name.rsplit(".", 1)[-1]: m for m in tar.getmembers() if m.isfile()}
        if not {"inv", "dat"} <= members.keys():
            raise BadData("GHCN temperature archive: expected files are missing")
        stations = parse_inventory(tar.extractfile(members["inv"]).read().decode("latin-1"), (38, 68))
        found = {c["id"]: near(c, stations) for c in cities}
        series = {s["id"]: {} for group in found.values() for s in group}
        for raw in tar.extractfile(members["dat"]):
            ln = raw.decode("latin-1").rstrip("\n")
            if ln[:11] in series and ln[11:15] >= START[:4] and ln[15:19] == "TAVG":
                series[ln[:11]].update(parse_temp_line(ln))
    return {c: [dict(s, data=series[s["id"]]) for s in group] for c, group in found.items()}


def choose(candidates, trusted=lambda s: True) -> dict | None:
    """The nearest station with enough months. Accepts a lazy sequence, to save downloads."""
    return next((s for s in candidates if len(s["data"]) >= MIN_MONTHS and trusted(s)), None)


def fetch(src: dict, cities: list[dict], trusted=lambda city, s: True, pause: float = 0.2):
    """Yield (city, {'rain': station or None, 'temp': station or None}).

    `trusted` can refuse a rainfall station, so the next nearest is tried.
    """
    temps = read_temps(http.get(src["temp_url"], timeout=300).content, cities)
    stations = parse_inventory(http.get(src["inventory_url"]).text, (41, 79))

    def rain_candidates(city):
        for s in near(city, stations):
            yield dict(s, data=parse_rain(http.get(f"{src['rain_url']}{s['id']}.csv").text))
            time.sleep(pause)

    for city in cities:
        yield city, dict(rain=choose(rain_candidates(city), lambda s, c=city: trusted(c, s)), temp=choose(temps[city["id"]]))
