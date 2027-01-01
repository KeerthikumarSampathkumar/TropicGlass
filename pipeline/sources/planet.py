"""World records for the "Our planet" page, from open files kept by DataHub.

Each function takes the CSV text and returns (data, data_through). They only pick
and average; nothing is modelled or filled in.
"""
from __future__ import annotations

import csv
import io
from collections import defaultdict

from .. import http
from ..store import BadData


def rows(text: str, *need: str) -> list[dict]:
    out = list(csv.DictReader(io.StringIO(text)))
    if not out or not set(need) <= out[0].keys():
        raise BadData(f"unexpected columns; needed {', '.join(need)}")
    return out


def checked(series: list[list], least: int, low: float, high: float) -> tuple[list, str]:
    """[[year, value], ...] in order, with enough years and believable values."""
    series.sort()
    if len(series) < least or len({y for y, _ in series}) != len(series):
        raise BadData(f"only {len(series)} years, or repeated ones")
    if any(not low <= v <= high for _, v in series):
        raise BadData("implausible value")
    return series, str(series[-1][0])


def sea_ice(text: str):
    """Smallest Arctic sea ice extent each year, million km2."""
    got = [[int(r["year"]), float(r["min_extent_mkm2"])] for r in rows(text, "year", "hemisphere", "min_extent_mkm2", "min_date")
           # This year's low is final only once September's low has passed.
           if r["hemisphere"] == "north" and r["min_date"][5:7] in ("08", "09", "10")]
    return checked(got, 40, 0, 10)


def ice_sheets(text: str):
    """Greenland and Antarctica together: yearly mean change since 2003, billion tonnes."""
    by = defaultdict(dict)
    for r in rows(text, "date", "greenland_gt", "antarctica_gt"):
        by[int(r["date"][:4])].setdefault(r["date"][5:7], float(r["greenland_gt"]) + float(r["antarctica_gt"]))
    full = {y: sum(m.values()) / len(m) for y, m in by.items() if len(m) >= 8}
    if 2003 not in full:
        raise BadData("2003 is missing")
    return checked([[y, round(v - full[2003])] for y, v in full.items()], 15, -50000, 2000)


def glaciers(text: str):
    """Average change in glacier thickness since 1956, metres of water."""
    return checked([[int(r["year"]), float(r["cumulative_balance_m_we"])] for r in rows(text, "year", "cumulative_balance_m_we")], 50, -100, 5)


def sea_level(text: str):
    """Sea level from satellites since 1993, millimetres."""
    got = sorted([int(r["year"]), float(r["gmsl_mm"])] for r in rows(text, "year", "gmsl_mm"))
    return checked([[y, round(v - got[0][1], 1)] for y, v in got], 25, -20, 500)


def ocean_heat(text: str):
    """Heat in the top 700 m of the sea against the long-term average, 10^22 joules."""
    return checked([[int(r["year"]), float(r["heat_content_anomaly"])] for r in rows(text, "year", "depth", "region", "heat_content_anomaly")
                    if r["depth"] == "0-700 m" and r["region"] == "World Ocean"], 60, -30, 100)


def forest_area(text: str):
    """World forest area in FAO's six reporting years, million hectares."""
    return checked([[int(r["year"]), round(float(r["forest_area_mha"]), 1)] for r in rows(text, "level", "year", "forest_area_mha") if r["level"] == "world"], 6, 3000, 5000)


def tree_loss(text: str):
    """World tree cover loss each year, million hectares."""
    return checked([[int(r["year"]), float(r["loss_mha"])] for r in rows(text, "year", "loss_mha")], 20, 5, 100)


def hunger(text: str):
    """People without enough to eat, millions."""
    return checked([[int(r["year"]), float(r["undernourished_millions"])] for r in rows(text, "area", "year", "undernourished_millions") if r["area"] == "World"], 20, 200, 2000)


# Only groups where nearly every known species has been checked, so the share is fair.
GROUPS = dict(amphibians=("AMPHIBIA",), mammals=("MAMMALIA",), birds=("AVES",), reptiles=("REPTILIA",), sharks=("CHONDRICHTHYES",), conifers=("PINOPSIDA",))


def red_list(text: str):
    """Share of species threatened, as IUCN works it out: leaving out species that are
    extinct or too little known to judge."""
    count = defaultdict(lambda: [0, 0])
    total, threatened = 0, 0
    for r in rows(text, "class_name", "category", "infra_rank"):
        if r["infra_rank"]:
            continue  # subspecies
        bad = r["category"] in ("CR", "EN", "VU")
        total, threatened = total + 1, threatened + bad
        if r["category"] not in ("DD", "EX", "EW"):
            count[r["class_name"]][0] += 1
            count[r["class_name"]][1] += bad
    groups = {g: dict(judged=(n := sum(count[c][0] for c in cs)), percent=round(100 * sum(count[c][1] for c in cs) / n)) for g, cs in GROUPS.items() if sum(count[c][0] for c in cs)}
    if len(groups) < len(GROUPS) or total < 150_000 or not 0.15 < threatened / total < 0.5:
        raise BadData("Red List: groups missing or totals implausible")
    return dict(assessed=total, threatened=threatened, groups=groups), "2026-07"


PARSERS = dict(sea_ice=sea_ice, ice_sheets=ice_sheets, glaciers=glaciers, sea_level=sea_level, ocean_heat=ocean_heat,
               forest_area=forest_area, tree_loss=tree_loss, hunger=hunger, red_list=red_list)


def fetch(key: str, url: str):
    return PARSERS[key](http.get(url, timeout=180).text)
