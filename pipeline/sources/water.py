"""Water stored on and under the land, weighed from space by GRACE and GRACE-FO.

The satellites measure all water together: groundwater, soil moisture, rivers,
lakes, reservoirs and snow. They see areas of about 200,000 km2 and larger, so
each figure here is the average over land within 250 km of a point.
"""
from __future__ import annotations

import re
import tempfile
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import requests

from .. import land
from ..http import USER_AGENT
from ..store import BadData

RADIUS_KM = 250
MIN_AREA_KM2 = 80_000  # less land than this within reach, such as a small island, is mostly sea noise
MIN_MONTHS = 8


def months_of(days: np.ndarray, units: str) -> list[int]:
    """Month numbers (year * 12 + month - 1) from 'days since 2002-01-01...'."""
    m = re.search(r"days since (\d{4})-(\d{1,2})-(\d{1,2})", units)
    if not m:
        raise BadData(f"GRACE: unexpected time units {units!r}")
    start = date(*map(int, m.groups()))
    return [(d := start + timedelta(days=float(x))).year * 12 + d.month - 1 for x in days]


def one_degree(grid: np.ndarray, lat: np.ndarray, lon: np.ndarray) -> np.ndarray:
    """A quarter-degree map as 1-degree averages, north first and from 180W."""
    grid = grid[np.argsort(-lat)]
    grid = grid[:, np.argsort((lon + 180) % 360)]
    return grid.reshape(180, 4, 360, 4).mean(axis=(1, 3))


def neighbours(ids: np.ndarray) -> list[tuple[np.ndarray, np.ndarray]]:
    """For each 2-degree cell: the 1-degree land cells within reach, and their areas in km2."""
    share = land.share()
    row, col = np.nonzero(share >= 0.5)
    lat, lon = 89.5 - row, -179.5 + col
    area = share[row, col] * np.cos(np.radians(lat)) * 111.2**2
    out = []
    for a, b in zip(*land.centres(ids)):
        h = np.sin(np.radians(lat - a) / 2) ** 2 + np.cos(np.radians(a)) * np.cos(np.radians(lat)) * np.sin(np.radians(lon - b) / 2) ** 2
        near = 12742 * np.arcsin(np.sqrt(h)) <= RADIUS_KM
        out.append((row[near] * 360 + col[near], area[near]))
    return out


def yearly(months: list[int], values: np.ndarray) -> tuple[list[int], np.ndarray]:
    """Yearly means with the usual seasonal cycle removed, so a year with some missing
    months is not skewed. Years with fewer than eight months are left as gaps."""
    m = np.asarray(months)
    clean = values.copy()
    for k in range(12):
        if (pick := m % 12 == k).any():
            clean[pick] -= values[pick].mean(axis=0)
    years = list(range(m.min() // 12, m.max() // 12 + 1))
    out = np.full((len(years), values.shape[1]), np.nan)
    for i, y in enumerate(years):
        if len(set(m[pick := m // 12 == y])) >= MIN_MONTHS:
            out[i] = clean[pick].mean(axis=0)
    return years, out


def parse(path: Path) -> tuple[dict, str]:
    import h5py

    with h5py.File(path) as f:
        if not {"lwe_thickness", "time", "lat", "lon"} <= set(f):
            raise BadData(f"GRACE: unexpected contents {sorted(f)[:8]}")
        attrs = {k.lower(): v for k, v in f["time"].attrs.items()}
        units = attrs.get("units", b"")
        months = months_of(f["time"][:], units.decode() if isinstance(units, bytes) else str(units))
        lat, lon, grid = f["lat"][:].astype(float), f["lon"][:].astype(float), f["lwe_thickness"]
        if grid.shape != (len(months), 720, 1440) or len(months) < 150 or min(months) != 2002 * 12 + 3:
            raise BadData(f"GRACE: unexpected shape {grid.shape}")
        ids = land.cells()
        reach = [(a, w) if w.sum() >= MIN_AREA_KM2 else None for a, w in neighbours(ids)]
        ids, reach = ids[[r is not None for r in reach]], [r for r in reach if r]
        values = np.empty((len(months), len(ids)))
        for i in range(len(months)):
            flat = one_degree(grid[i].astype(float), lat, lon).ravel()
            values[i] = [np.average(flat[a], weights=w) for a, w in reach]
    if not np.isfinite(values).all() or np.abs(values).max() > 2000:
        raise BadData("GRACE: missing or implausible values")
    years, means = yearly(months, values)
    last = max(months)
    return dict(radius_km=RADIUS_KM, years=years, cells=ids.tolist(),
                cm=[[None if np.isnan(x) else round(float(x), 1) for x in col] for col in means.T]), f"{last // 12}-{last % 12 + 1:02d}"


def fetch(url: str, have: str | None) -> tuple[dict, str, str] | None:
    """Download the single large file, unless it has not changed since we last read it."""
    with requests.get(url, stream=True, timeout=(30, 120), headers={"User-Agent": USER_AGENT}) as r:
        r.raise_for_status()
        stamp = r.headers.get("Last-Modified", "")
        if have and stamp == have:
            return None
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "grace.nc"
            with path.open("wb") as f:
                for block in r.iter_content(1 << 20):
                    f.write(block)
            size = int(r.headers.get("Content-Length", 0))
            if size and path.stat().st_size != size:
                raise BadData("GRACE: the download was cut short")
            return *parse(path), stamp
