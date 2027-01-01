"""Write tests/fixtures/browser.json: invented data and the pipeline's results for it.

src/analyse.test.ts runs the same data through the browser's version of the
analysis and expects the same results. Run this again after changing
pipeline/analyse.py or pipeline/stats.py:  python -m scripts.browser_fixture
"""
from __future__ import annotations

import json

import numpy as np

from pipeline.analyse import analyse_city
from pipeline.config import ROOT
from pipeline.phases import classify
from pipeline.seasons import SEASONS

PATH = ROOT / "tests" / "fixtures" / "browser.json"


def build() -> dict:
    rng = np.random.default_rng(7)
    n = 45 * 12
    months = [f"{1981 + i // 12}-{i % 12 + 1:02d}" for i in range(n)]
    wave = np.convolve(rng.normal(size=n + 40), np.hanning(20) / 3.2, "same")[20:-20]
    enso = [dict(season=SEASONS[i % 12], year=1981 + i // 12, roni=round(float(v), 2)) for i, v in enumerate(wave)]
    for row, phase in zip(enso, classify([r["roni"] for r in enso])):
        row["phase"] = phase
    time, cycle = np.arange(n), np.cos(np.arange(n) * np.pi / 6)
    rain = np.maximum(3 + 3 * cycle - 1.1 * wave * (cycle > -0.3) + rng.gamma(2, 0.6, n) - 1.2, 0)
    temp = 26 + 2 * cycle + 0.0016 * time + 0.35 * wave + rng.normal(0, 0.4, n)
    series = lambda a, d=3: {m: round(float(v), d) for m, v in zip(months, a)}
    data = dict(
        power=dict(temp=series(temp), rain=series(rain)),
        era5=dict(temp=series(temp - 1.5 + rng.normal(0, 0.2, n)), rain=series(np.maximum(rain + rng.normal(0, 0.5, n), 0))),
        enso=enso, volcanic=[1983, 1991, 1992, 1993],
        indices={k: series(rng.normal(size=n) + 0.3 * wave, 2) for k in ("dmi", "nao", "sam")})
    del data["power"]["rain"]["1999-07"]  # a gap, which must stay a gap
    full = analyse_city({}, data["power"], data["era5"], enso, data["indices"], data["volcanic"])
    single = analyse_city({}, data["power"], None, enso, data["indices"], data["volcanic"])
    for r in (full, single):
        for v in ("rain", "temp"):
            r[v].pop("station")
        r["rain"].pop("removed")
        r.pop("city")
    return dict(inputs=data, full=full, single=single)


if __name__ == "__main__":
    PATH.write_text(json.dumps(build(), separators=(",", ":")) + "\n", "utf-8")
