"""Build public/projections.json from the IPCC AR6 Atlas regional model averages.

The source files never change, so this runs once, by hand, not every month:

    git clone https://github.com/IPCC-WG1/Atlas.git && git -C Atlas checkout ed29da3
    python scripts/build_projections.py Atlas

For each IPCC region it gives the change against 1995-2014 in yearly temperature
(°C) and rainfall (%), as the middle model and the 10th to 90th percentile across
models. Every model that has all three scenarios counts once.
"""
from __future__ import annotations

import csv
import json
import re
import sys
from calendar import monthrange
from collections import defaultdict
from pathlib import Path

import numpy as np

COMMIT = "ed29da33d38ae767d19caafd4cde06042cbe00f4"
SCENARIOS = ("ssp126", "ssp245", "ssp370")
BASELINE = (1995, 2014)
PERIODS = ((2021, 2040), (2041, 2060), (2081, 2100))
OUT = Path(__file__).resolve().parent.parent / "public" / "projections.json"


def yearly(path: Path) -> dict[str, dict[int, float]]:
    """Day-weighted yearly means per region. A year with a missing month is left out."""
    lines = [x for x in path.read_text("utf-8").splitlines() if not x.startswith("#")]
    total, seen = defaultdict(lambda: defaultdict(float)), defaultdict(lambda: defaultdict(int))
    for row in csv.DictReader(lines):
        y, m = int(row["date"][:4]), int(row["date"][5:7])
        for region, v in row.items():
            if region != "date" and v not in ("NA", ""):
                d = monthrange(y, m)[1]
                total[region][y] += float(v) * d
                seen[region][y] += 1
    return {r: {y: s / (366 if monthrange(y, 2)[1] == 29 else 365) for y, s in by.items() if seen[r][y] == 12}
            for r, by in total.items()}


def period(values: dict[int, float], span: tuple[int, int]) -> float | None:
    years = [values[y] for y in range(span[0], span[1] + 1) if y in values]
    # Some models stop a year early, so allow one missing year in twenty.
    return sum(years) / len(years) if len(years) >= span[1] - span[0] else None


def changes(folder: Path) -> tuple[dict, list[str]]:
    """{region: {scenario: [[each model's change], ...one list per period]}}, and the models used."""
    files = defaultdict(dict)
    for p in sorted(folder.glob("*.csv")):
        model, run = re.fullmatch(r"CMIP6_(.+?)_(historical|ssp\d+)_.+\.csv", p.name).groups()
        files[model][run] = p
    used = [m for m, f in files.items() if {"historical", *SCENARIOS} <= f.keys()]
    out = defaultdict(lambda: {s: [[] for _ in PERIODS] for s in SCENARIOS})
    percent = "_pr_" in folder.name
    for model in used:
        past = yearly(files[model]["historical"])
        for s in SCENARIOS:
            future = yearly(files[model][s])
            for region, values in future.items():
                base = period(past.get(region, {}), BASELINE)
                for i, span in enumerate(PERIODS):
                    v = period(values, span)
                    if base is None or v is None:
                        continue
                    out[region][s][i].append(100 * (v / base - 1) if percent else v - base)
    return out, used


def summary(values: list[float], digits: int) -> dict:
    """Low, middle and high, plus the share of models that agree on the direction."""
    a = np.asarray(values)
    low, mid, high = np.percentile(a, [10, 50, 90])
    up = float((a > 0).mean())
    return dict(low=round(float(low), digits), mid=round(float(mid), digits), high=round(float(high), digits),
                agree=round(max(up, 1 - up), 2), n=len(a))


PLAIN = dict(SEA="Southeast Asia", SAS="South Asia", EAS="East Asia", WCE="Western and Central Europe",
             SAM="the South American monsoon region", NZ="New Zealand", CAR="the Caribbean", MED="the Mediterranean",
             SAH="the Sahara", ARP="the Arabian Peninsula", TIB="the Tibetan Plateau", RAR="the Russian Arctic",
             RFE="the Russian Far East", NEAF="North-eastern Africa", SEAF="South-eastern Africa (north)",
             WSAF="South-western Africa", ESAF="South-eastern Africa", BOB="the Bay of Bengal", ARS="the Arabian Sea",
             GIC="Greenland and Iceland")


def spell_out(key: str, name: str) -> str:
    """'N.W.South-America' becomes 'North-western South America'."""
    if key in PLAIN:
        return PLAIN[key]
    full = dict(N="Northern", S="Southern", E="Eastern", W="Western", C="Central")
    name = re.sub(r"\b([NS])\.([EW])\.", lambda m: f"{'North' if m[1] == 'N' else 'South'}-{full[m[2]].lower()} ", name.replace("-", " "))
    name = re.sub(r"\b([NSEWC])\.", lambda m: f"{full[m[1]]} ", name).replace(".", " ")
    name = re.sub(r"\s+", " ", name).strip()
    return f"the {name}" if "Ocean" in name else name


def main(root: Path) -> None:
    data = root / "datasets-aggregated-regionally" / "data" / "CMIP6"
    got, models = {}, {}
    for v in ("tas", "pr"):
        for area in ("land", "landsea"):
            got[v, area], models[v] = changes(data / f"CMIP6_{v}_{area}")
    shapes = json.loads((root / "reference-regions" / "IPCC-WGI-reference-regions-v4.geojson").read_text("utf-8"))
    regions = []
    for f in shapes["features"]:
        p, g = f["properties"], f["geometry"]
        # Land figures where the region has land. Ocean regions, which hold small
        # islands, have only an average that is mostly sea.
        area = "landsea" if p["Type"] == "Ocean" else "land"
        rings = [g["coordinates"][0]] if g["type"] == "Polygon" else [x[0] for x in g["coordinates"]]
        regions.append(dict(
            id=p["Acronym"], name=spell_out(p["Acronym"], p["Name"]), sea=area == "landsea",
            rings=[[[round(x, 2), round(y, 2)] for x, y, *_ in ring] for ring in rings],
            temp={s: [summary(v, 1) for v in got["tas", area][p["Acronym"]][s]] for s in SCENARIOS},
            rain={s: [summary(v, 0) for v in got["pr", area][p["Acronym"]][s]] for s in SCENARIOS}))
    OUT.write_text(json.dumps(dict(
        source="IPCC AR6 WGI Atlas, CMIP6 regional averages", url=f"https://github.com/IPCC-WG1/Atlas/tree/{COMMIT}",
        terms="CC BY 4.0", baseline=BASELINE, periods=PERIODS, models={k: len(v) for k, v in models.items()},
        regions=regions), ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
    world = {s: [round(float(np.median(v)), 2) for v in got["tas", "landsea"]["world"][s]] for s in SCENARIOS}
    print(f"{len(regions)} regions, models {[len(v) for v in models.values()]}, world warming {world}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
