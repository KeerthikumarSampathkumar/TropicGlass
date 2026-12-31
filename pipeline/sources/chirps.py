"""CHIRPS v3 monthly rainfall, on a grid of about 5 km.

One map per month, over 500 of them. We read only the few pixels we need from
each, a few files at a time, and carry on next run if time is short.
"""
from __future__ import annotations

import math
from calendar import monthrange
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from time import monotonic

from ..http import USER_AGENT
from ..store import BadData

START = 1981
MAX_LAT = 60
REACH = 3  # pixels, about 15 km: how far to look for land if a city's own pixel is sea
WORKERS = 4
ENV = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif", GDAL_HTTP_MAX_RETRY=3,
           GDAL_HTTP_RETRY_DELAY=5, GDAL_HTTP_TIMEOUT=60, GDAL_HTTP_USERAGENT=USER_AGENT, VSI_CACHE=True)


def file_url(base: str, month: str) -> str:
    return f"{base}chirps-v3.0.{month[:4]}.{month[5:]}.tif"


def months_until(today: date) -> list[str]:
    """Newest first: last month and earlier. The newest may not be published yet."""
    last = today.year * 12 + today.month - 2
    return [f"{m // 12}-{m % 12 + 1:02d}" for m in range(last, START * 12 - 1, -1)]


def _valid(v, nodata) -> bool:
    return v is not None and math.isfinite(v) and v >= 0 and v != nodata


def find_cell(ds, city: dict) -> list[int] | None:
    """The city's pixel, or the nearest land pixel. Chosen once, then used for every month."""
    from rasterio.windows import Window

    if abs(city["lat"]) >= MAX_LAT:
        return None
    row, col = ds.index(city["lon"], city["lat"])
    top, left = max(row - REACH, 0), max(col - REACH, 0)
    block = ds.read(1, window=Window(left, top, 2 * REACH + 1, 2 * REACH + 1))
    cells = [((top + i - row) ** 2 + (left + j - col) ** 2, top + i, left + j)
             for i in range(block.shape[0]) for j in range(block.shape[1]) if _valid(float(block[i, j]), ds.nodata)]
    return list(min(cells)[1:]) if cells else None


def read_month(path: str, cells: dict[str, list[int]], month: str) -> dict[str, float | None]:
    """Rainfall per city in mm/day, to match the other sources. None where there is no value."""
    import rasterio
    from rasterio.windows import Window

    out, n = {}, monthrange(int(month[:4]), int(month[5:]))[1]
    with rasterio.Env(**ENV), rasterio.open(path) as ds:
        if abs(ds.res[0] - 0.05) > 1e-4:
            raise BadData(f"CHIRPS: unexpected grid {ds.res}")
        for cid, (row, col) in cells.items():
            v = float(ds.read(1, window=Window(col, row, 1, 1))[0, 0])
            if _valid(v, ds.nodata) and v > 4000:
                raise BadData(f"CHIRPS: implausible {v} mm in {month}")
            out[cid] = round(v / n, 4) if _valid(v, ds.nodata) else None
    return out


def update(base: str, cities: list[dict], saved: dict, today: date, minutes: float, prefix="/vsicurl/"):
    """Add missing months to `saved`. Returns (saved, months still to do, error or None).

    After an error, the months already read are kept, so the next run starts from there.
    """
    import rasterio
    from rasterio.errors import RasterioIOError

    keep = {c["id"]: [c["lat"], c["lon"]] for c in cities}
    places = saved.get("places", {})
    data = {i: d for i, d in saved.get("data", {}).items() if places.get(i) == keep.get(i)}
    cells = {i: c for i, c in saved.get("cells", {}).items() if i in data}
    new = [c for c in cities if c["id"] not in cells]
    if new:
        # A settled month, so the file certainly exists.
        with rasterio.Env(**ENV), rasterio.open(prefix + file_url(base, "2020-01")) as ds:
            for c in new:
                cells[c["id"]], data[c["id"]] = find_cell(ds, c), {}
    wanted = {i: c for i, c in cells.items() if c}
    todo = [m for m in months_until(today) if any(m not in data[i] for i in wanted)]
    unpublished = set(todo) & set(months_until(today)[:2])

    def job(month):
        need = {i: c for i, c in wanted.items() if month not in data[i]}
        try:
            return month, read_month(prefix + file_url(base, month), need, month)
        except RasterioIOError:
            if month in unpublished:
                return month, None
            raise

    stop, done, error = monotonic() + minutes * 60, 0, None
    with ThreadPoolExecutor(WORKERS) as pool:
        for i in range(0, len(todo), WORKERS * 4):
            if monotonic() > stop:
                break
            batch = todo[i : i + WORKERS * 4]
            try:
                for month, values in pool.map(job, batch):
                    for cid, v in (values or {}).items():
                        data[cid][month] = v
            except (RasterioIOError, BadData) as e:
                error = e
                break
            done += len(batch)
    data = {i: dict(sorted(d.items())) for i, d in data.items()}
    return dict(places=keep, cells=cells, data=data), len(todo) - done, error


def series(saved: dict, city: dict) -> dict[str, float] | None:
    """One city's months, leaving out those with no value. None until every past year is in."""
    if saved["places"].get(city["id"]) != [city["lat"], city["lon"]]:
        return None
    d = {m: v for m, v in saved["data"].get(city["id"], {}).items() if v is not None}
    return d if d and min(d) <= f"{START}-12" else None
