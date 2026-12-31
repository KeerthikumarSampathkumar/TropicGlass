"""Make a folder of invented data for working on the interface without a network.

    python -m pipeline.demo demo-public

Every file is marked "demo": true. The site then shows a permanent warning
banner, and scripts/check-data.mjs refuses to build a release from it.
"""
from __future__ import annotations

import math
import shutil
import sys
import zlib
from pathlib import Path

import numpy as np

from .config import DEFAULT_PATHS, Paths, load_cities, load_sources
from .refresh import Report, build
from .seasons import SEASONS
from .store import read, write

LAST = 2025


def make(out: Path) -> None:
    rng = np.random.default_rng(7)
    paths = Paths(raw=out / "raw", public=out / "data")
    shutil.rmtree(out, ignore_errors=True)
    months = [(y, m) for y in range(1950, LAST + 1) for m in range(1, 13)]
    x, wave = 0.0, []
    for i in range(len(months)):
        x = 0.9 * x + rng.normal(0, 0.28)
        wave.append(x + 0.7 * math.sin(i / 7.3))

    def save(name, data, through, **extra):
        write(paths.raw / f"{name}.json", dict(source=name, url="demo", fetched_at="2000-01-01T00:00:00Z",
                                               data_through=through, **extra, data=data))

    end = f"{LAST}-12"
    enso = [dict(season=SEASONS[m - 1], year=y, value=round(w, 2)) for (y, m), w in zip(months, wave)]
    save("roni", enso, end)
    save("oni", [dict(r, value=round(r["value"] + (r["year"] - 1990) * 0.006, 2)) for r in enso], end)
    for k in ("dmi", "nao", "sam"):
        save(k, {f"{y}-{m:02d}": round(float(rng.normal(0, 0.5)), 2) for y, m in months}, end)
    igcc = read(DEFAULT_PATHS.raw / "igcc.json")
    if igcc:  # published figures are used as they are
        write(paths.raw / "igcc.json", igcc)
    cities = load_cities()
    chirps = dict(places={}, cells={}, data={})
    for c in cities:
        r = np.random.default_rng(zlib.crc32(c["id"].encode()))
        effect, base_t, amp = r.normal(0, 0.5), 28 - abs(c["lat"]) * 0.4, abs(c["lat"]) * 0.25
        for kind, noise in (("power", 1.0), ("era5", 1.1)):
            temp, rain = {}, {}
            for (y, m), w in zip(months, wave):
                if y < 1981:
                    continue
                k = f"{y}-{m:02d}"
                hemi = 1 if c["lat"] >= 0 else -1
                cycle = -math.cos((m - 1) / 6 * math.pi) * hemi
                temp[k] = round(base_t + amp * cycle + 0.025 * (y - 1981) + 0.2 * effect * w + r.normal(0, 0.6) * noise, 2)
                rain[k] = round(max(0.0, (3 + 2.4 * cycle) * (1 + 0.35 * effect * w) * r.gamma(6, 1 / 6)), 2)
            if kind == "power":
                fake = lambda s, k: dict(id="DEMO", name="DEMO STATION", km=9.0, elevation_m=50.0, lat=0, lon=0, data={m: round(max(0.0, v * k + r.normal(0, 0.3)), 3) for m, v in s.items()})
                save(f"ghcn/{c['id']}", dict(rain=fake(rain, 1.1), temp=fake(temp, 1.0)), end, lat=c["lat"], lon=c["lon"])
            if kind == "era5":
                chirps["places"][c["id"]] = [c["lat"], c["lon"]]
                chirps["data"][c["id"]] = {m: round(max(0.0, v * 0.95 + r.normal(0, 0.2)), 3) for m, v in rain.items()}
                parts = {k: int(r.gamma(2, 2e6)) for k in ("power", "transportation", "buildings", "manufacturing", "waste", "fossil-fuel-operations", "mineral-extraction")}
                save(f"trace/{c['id']}", dict(area=dict(id="demo", name="DEMO AREA"), year=LAST, total=sum(parts.values()), sectors=dict(sorted(parts.items(), key=lambda kv: -kv[1]))), str(LAST), lat=c["lat"], lon=c["lon"])
            save(f"{kind}/{c['id']}", dict(temp=temp, rain=rain), end, lat=c["lat"], lon=c["lon"])
    save("chirps", chirps, end)
    build(cities, paths, load_sources(), Report(None), demo=True)


if __name__ == "__main__":
    make(Path(sys.argv[1] if len(sys.argv) > 1 else "demo-public"))
