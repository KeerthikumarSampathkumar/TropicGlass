"""How often have monthly forecasts from the model we show been right?

ECMWF has run its seasonal model, SEAS5, for past years as if it did not know what
came next. This compares 24 years of those runs (1993 to 2016, started every month)
with what ERA5 says happened, for every 2-degree cell of land. It uses the same rule
as the site (`lean` in src/place.ts) for when to say a month leans one way.

It runs once, by hand, from .github/workflows/track-record.yml:

    python -m scripts.track_record observed out     what happened
    python -m scripts.track_record year 1993 out    one year of past forecasts
    python -m scripts.track_record score out        compare, and write public/track-record.json

Nothing is corrected or tuned. Years are compared with the average of the other years.
"""
from __future__ import annotations

import json
import sys
from calendar import monthrange
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import numpy as np

from pipeline import land
from pipeline.config import ROOT

YEARS = range(1993, 2017)
LEADS = (2, 3, 4, 5, 6)  # the month a run starts in is 1. The site's first full month is 2.
GROUPS = dict(near=(0, 1), far=(2, 3, 4))  # positions in LEADS
MEMBERS = 10  # of 25, because that is how the files are split
DAYS = 184  # the longest six months
VARIABLES = dict(temp="t2m", rain="pr")
OUT = ROOT / "public" / "track-record.json"
LEAN = dict(temp=(70, 30), rain=(60, 20))  # as in src/place.ts
MIN_LEANS = 30
RESAMPLES = 1000


def remote(bucket: str, prefix: str):
    import icechunk as ic
    return ic.s3_storage(bucket=bucket, prefix=prefix, region="us-east-2", anonymous=True)


def opened(storage, group: str):
    import icechunk as ic
    import xarray as xr
    store = ic.Repository.open(storage=storage).readonly_session("main").store
    return xr.open_zarr(store, group=group, consolidated=False, decode_timedelta=True, chunks=None)


def span(year: int, month: int, lead: int) -> tuple[slice, int]:
    """Where a whole month sits in a run started on the 1st, and its month number."""
    n = year * 12 + month - 1 + lead - 1
    first = (date(n // 12, n % 12 + 1, 1) - date(year, month, 1)).days
    return slice(first, first + monthrange(n // 12, n % 12 + 1)[1]), n


def forecasts(year: int, storage=None) -> np.ndarray:
    """[variable, start month, lead, member, cell]: monthly means for one year's twelve runs."""
    ds = opened(storage or remote("planette-c3s-seasonal-forecasts", "seas5_ic/hindcast"), "single/1platx1plon")
    ids = land.cells()

    def one(job):
        v, month = job
        run = ds[VARIABLES[v]].sel(init_time=np.datetime64(f"{year}-{month:02d}-01")).isel(number=slice(0, MEMBERS), lead=slice(0, DAYS))
        run = run.transpose("number", "lead", "lat", "lon")
        x = run.values
        months = np.stack([x[:, span(year, month, k)[0]].mean(axis=1, dtype=float) for k in LEADS])
        return land.to_cells(months, run.lat.values, run.lon.values, ids).astype("float32")

    with ThreadPoolExecutor(2) as pool:  # each run is about half a gigabyte in memory
        done = list(pool.map(one, [(v, m) for v in VARIABLES for m in range(1, 13)]))
    return np.stack(done).reshape(len(VARIABLES), 12, *done[0].shape)


def observed(storage=None) -> np.ndarray:
    """[variable, month since January 1993, cell], through the last month any run reaches."""
    ds = opened(storage or remote("planette-era5", "ERA5_ic/month"), "single/0p25latx0p25lon")
    ids, last = land.cells(), span(YEARS[-1], 12, LEADS[-1])[1]
    out = np.full((len(VARIABLES), last - YEARS[0] * 12 + 1, len(ids)), np.nan, "float32")
    for i, name in enumerate(VARIABLES.values()):
        for year in range(YEARS[0], last // 12 + 1):
            part = ds[name].sel(time=str(year)).transpose("time", "lat", "lon")
            at = [int(t[:4]) * 12 + int(t[5:7]) - 1 - YEARS[0] * 12 for t in part.time.values.astype("datetime64[D]").astype(str)]
            keep = [k for k, n in enumerate(at) if n < out.shape[1]]
            out[i, [at[k] for k in keep]] = land.to_cells(part.values[keep], part.lat.values, part.lon.values, ids)
    if np.isnan(out).any():
        raise SystemExit("ERA5: some months are missing")
    return out


def lean(v: str, chance: np.ndarray, shift: np.ndarray) -> np.ndarray:
    """1, -1 or 0 for no clear lean."""
    up, down = LEAN[v]
    return np.where((chance >= up) & (shift > 0), 1, np.where((chance <= down) & (shift < 0), -1, 0))


def score(v: str, runs: np.ndarray, seen: np.ndarray, seed: int = 1) -> dict[str, dict[str, np.ndarray]]:
    """runs [year, start, lead, member, cell] and seen [year, start, lead, cell].

    For each group of leads: how many leans, how many were right, and how many would have
    been right by always saying the same without a forecast. The range on the difference
    comes from redrawing whole years.
    """
    n = len(runs)
    others = lambda x: (x.sum(axis=0) - x) / (n - 1)
    each = runs.mean(axis=3)
    usual = others(each)
    shift = each - usual
    chance = 100 * (runs > usual[:, :, :, None]).mean(axis=3)
    said = lean(v, chance, shift)
    wet = seen > others(seen)
    often = wet.mean(axis=0)  # how often this month is above average anyway
    right = np.where(said == 1, wet, ~wet) & (said != 0)
    guess = np.where(said == 1, often, 1 - often) * (said != 0)
    weights = np.random.default_rng(seed).multinomial(n, [1 / n] * n, RESAMPLES).astype(float)
    out = {}
    for name, at in GROUPS.items():
        add = lambda x: x[:, :, list(at)].sum(axis=(1, 2), dtype=float)  # per year and cell
        leans, hits, chanced = add(said != 0), add(right), add(guess)
        total = np.maximum(leans.sum(axis=0), 1)
        gain = (weights @ (hits - chanced)) / np.maximum(weights @ leans, 1)
        low, high = np.percentile(gain, [2.5, 97.5], axis=0)
        enough = leans.sum(axis=0) >= MIN_LEANS
        out[name] = dict(n=leans.sum(axis=0).astype(int), right=np.rint(100 * hits.sum(axis=0) / total).astype(int),
                         guess=np.rint(100 * chanced.sum(axis=0) / total).astype(int),
                         verdict=np.where(~enough, 0, np.where(low > 0, 2, np.where(high < 0, -1, 1))))
    return out


def line_up(seen: np.ndarray) -> np.ndarray:
    """[month, cell] to [year, start, lead, cell]."""
    at = [[[span(y, m, k)[1] - YEARS[0] * 12 for k in LEADS] for m in range(1, 13)] for y in YEARS]
    return seen[np.array(at)]


def main(args: list[str]) -> None:
    folder = Path(args[-1])
    folder.mkdir(parents=True, exist_ok=True)
    if args[0] == "observed":
        x = observed()
        np.savez_compressed(folder / "observed.npz", x=x)
        print("ERA5", x.shape, "average temperature", x[0].mean(), "rain", x[1].mean())
    elif args[0] == "year":
        x = forecasts(int(args[1]))
        if not np.isfinite(x).all():
            raise SystemExit("some past forecasts are missing")
        np.savez_compressed(folder / f"{args[1]}.npz", x=x)
        print(args[1], x.shape, "average temperature", x[0].mean(), "rain", x[1].mean())
    else:
        runs = np.stack([np.load(folder / f"{y}.npz")["x"] for y in YEARS])  # a missing year stops here
        seen, ids, out, world = np.load(folder / "observed.npz")["x"], land.cells(), {}, {}
        area = np.cos(np.radians(land.centres(ids)[0]))
        for i, v in enumerate(VARIABLES):
            both, truth = runs[:, i], line_up(seen[i])
            # The two records must describe the same world, or the files were misread.
            match = np.corrcoef(both.mean(axis=(0, 1, 2, 3)), truth.mean(axis=(0, 1, 2)))[0, 1]
            print(v, "forecast and observed climates correlate at", round(float(match), 3))
            if match < 0.8:
                raise SystemExit(f"{v}: past forecasts and observations do not describe the same places")
            out[v] = score(v, both, truth)
            for g, r in out[v].items():
                world[f"{v}_{g}"] = {k: round(100 * float(area[r["verdict"] == code].sum() / area.sum()))
                                     for k, code in dict(better=2, unclear=1, worse=-1, few=0).items()}
                print(v, g, world[f"{v}_{g}"])
        OUT.write_text(json.dumps(dict(
            schema_version=1, years=[YEARS[0], YEARS[-1]], members=MEMBERS, world=world, cells=ids.tolist(),
            **{f"{v}_{g}": np.stack([r["n"], r["right"], r["guess"], r["verdict"]], 1).tolist() for v in out for g, r in out[v].items()}),
            separators=(",", ":")) + "\n", "utf-8")


if __name__ == "__main__":
    main(sys.argv[1:])
