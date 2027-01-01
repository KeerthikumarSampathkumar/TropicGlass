"""Fetch everything, then rebuild the site's data.

    python -m pipeline.refresh                    fetch and rebuild
    python -m pipeline.refresh --offline          rebuild from saved data only
    python -m pipeline.refresh --only igcc,roni   fetch some sources

A failed fetch never overwrites a good file. The failure and the age of the
data are recorded in public/data/status.json, which the site shows.
"""
from __future__ import annotations

import argparse
import time
from datetime import date

import requests

from . import http
from .analyse import analyse_city, globe_entry, round_floats, screen_station, volcanic_years
from .config import DEFAULT_PATHS, Paths, load_cities, load_sources
from .phases import classify
from .sources import chirps, enso, era5, forest, ghcn, igcc, indices, planet, power, trace, water
from .store import SCHEMA_VERSION, BadData, now, read, save_fetch, write

ALL = ("roni", "oni", "dmi", "nao", "sam", "igcc", "power", "era5", "ghcn", "trace", "forest", *planet.PARSERS, "water", "chirps")
# The first release of refresh.yml named every source it knew. Treat that list as "all",
# so sources added since are fetched without editing the workflow.
FIRST_RELEASE = {"roni", "oni", "dmi", "nao", "sam", "igcc", "power", "era5"}
REVISED = 6  # months
PER_CITY = ("power", "era5", "ghcn", "trace")
FAILURES = (requests.RequestException, BadData, ValueError, KeyError)


class Report:
    def __init__(self, previous: dict | None):
        self.sources = dict((previous or {}).get("sources", {}))

    def note(self, key: str, error: Exception | str | None = None) -> None:
        entry = dict(self.sources.get(key, {}), last_checked=now())
        entry["ok"] = error is None
        if error is None:
            entry.pop("error", None)
        else:
            entry["error"] = f"{type(error).__name__}: {error}"[:300] if isinstance(error, Exception) else error
            print(f"::warning title=Data source {key}::{entry['error']}; keeping the last good file")
        self.sources[key] = entry


def fetch_single(key: str, src: dict, paths: Paths) -> None:
    url = src["url"]
    if key in planet.PARSERS:
        data, through = planet.fetch(key, url)
    elif key in ("igcc", "forest"):
        data, through = (igcc if key == "igcc" else forest).fetch(url)
    else:
        text = http.get(url).text
        if key in ("roni", "oni"):
            data = enso.parse(text)
            through = enso.through(data)
        else:
            data = indices.parse_dmi(text) if key == "dmi" else indices.parse_year_table(text)
            through = max(data)
    save_fetch(paths.raw / f"{key}.json", source=key, url=url, data_through=through, data=data)


def fetch_power(src, cities, paths, report, pause=1.0) -> None:
    failed = []
    for i, city in enumerate(cities):
        path = paths.raw / "power" / f"{city['id']}.json"
        try:
            old = read(path)
            try:
                data, through, details = power.fetch(src["url"], city)
            except BadData:  # now and then one answer comes back garbled, so ask once more
                time.sleep(pause * 5)
                data, through, details = power.fetch(src["url"], city)
            if old and (old["lat"], old["lon"]) != (city["lat"], city["lon"]):
                path.unlink()  # the city moved, so the old series is for another place
            save_fetch(path, source="power", url=src["url"], data_through=through, data=data,
                       lat=city["lat"], lon=city["lon"], details=details)
        except FAILURES as e:
            failed.append(f"{city['name']} ({type(e).__name__}: {str(e)[:80]})")
            if len(failed) == i + 1 >= 3:
                report.note("power", f"stopped after 3 failures in a row: {e}")
                return
        time.sleep(pause)
    report.note("power", f"failed for {', '.join(failed)}" if failed else None)


def fetch_era5(src, cities, paths, report, limit: int, pause=20.0) -> None:
    """Long requests count many times against Open-Meteo's free limits. So a city we
    already have gets only its newest months, and new cities come a few per run."""
    short, full = [], []
    for city in cities:
        p, e = (read(paths.raw / k / f"{city['id']}.json") for k in ("power", "era5"))
        same_place = e and (e["lat"], e["lon"]) == (city["lat"], city["lon"])
        if not p or (same_place and e["data_through"] >= p["data_through"]):
            continue
        (short if same_place else full).append((city, int(p["data_through"][:4]), e if same_place else None))
    for city, end, old in short + full[:limit]:
        path = paths.raw / "era5" / f"{city['id']}.json"
        try:
            if old:
                # Start six months back, because ERA5 revises its latest months.
                n = int(old["data_through"][:4]) * 12 + int(old["data_through"][5:]) - 1 - REVISED
                start = f"{n // 12}-{n % 12 + 1:02d}"
                new, _ = era5.fetch(src["url"], city, end, start)
                data = {v: {m: x for m, x in old["data"][v].items() if m < start} | new[v] for v in new}
                through = min(max(d) for d in data.values())
            else:
                data, through = era5.fetch(src["url"], city, end)
                if path.exists():
                    path.unlink()  # the city moved
            save_fetch(path, source="era5", url=src["url"], data_through=through, data=data,
                       lat=city["lat"], lon=city["lon"])
        except FAILURES as e:
            report.note("era5", e)  # most likely the rate limit: stop and carry on next run
            return
        time.sleep(min(pause, 2) if old else pause)
    report.note("era5")
    if len(full) > limit:
        print(f"ERA5: {len(full) - limit} cities still to fetch. Run again tomorrow.")


def fetch_ghcn(src, cities, paths, report) -> None:
    failed = []

    def trusted(city, station) -> bool:
        p, e = (read(paths.raw / k / f"{city['id']}.json") for k in ("power", "era5"))
        return not (p and e) or screen_station(station, p["data"]["rain"], e["data"]["rain"]) is not None

    ids = lambda pair: [s and s["id"] for s in (pair["rain"], pair["temp"])]
    try:
        for city, stations in ghcn.fetch(src, cities, trusted):
            path = paths.raw / "ghcn" / f"{city['id']}.json"
            old = read(path)
            if old and ids(old["data"]) != ids(stations):
                path.unlink()  # a different station may rightly end earlier
            months = [m for s in stations.values() if s for m in s["data"]]
            try:
                save_fetch(path, source="ghcn", url=src["url"],
                           data_through=max(months, default="1981-01"), data=stations, lat=city["lat"], lon=city["lon"])
            except BadData as e:
                failed.append(f"{city['name']} ({e})")
    except FAILURES + (OSError,) as e:
        report.note("ghcn", e)
        return
    report.note("ghcn", f"kept older data for {', '.join(failed)}" if failed else None)


def fetch_chirps(src, cities, paths, report, minutes: float) -> None:
    path = paths.raw / "chirps.json"
    old = read(path)
    try:
        data, left, error = chirps.update(src["url"], cities, old["data"] if old else {}, date.today(), minutes)
        through = max((m for d in data["data"].values() for m, v in d.items() if v is not None), default="")
        if not through:
            raise error or BadData("CHIRPS: no months could be read")
        save_fetch(path, source="chirps", url=src["url"], data_through=through, data=data)
    except Exception as e:  # map-reading errors come in many types, and none may stop the refresh
        report.note("chirps", e)
        return
    report.note("chirps", error)
    if left > 0:
        print(f"CHIRPS: {left} months still to read. Run again to finish.")


def fetch_water(src, paths, report) -> None:
    path = paths.raw / "water.json"
    try:
        old = read(path)
        got = water.fetch(src["url"], old and old["stamp"])
        if got:
            data, through, stamp = got
            save_fetch(path, source="water", url=src["url"], data_through=through, data=data, stamp=stamp)
    except Exception as e:  # a broken map file can fail in many ways, and none may stop the refresh
        report.note("water", e)
        return
    report.note("water")


def fetch_trace(src, cities, paths, report, pause=0.5) -> None:
    where = lambda c: paths.raw / "trace" / f"{c['id']}.json"
    known = {}
    for c in cities:
        old = read(where(c))
        if old and (old["lat"], old["lon"]) == (c["lat"], c["lon"]):
            known[c["id"]] = old["data"]["area"]
    failed = []
    try:
        new = [c for c in cities if c["id"] not in known]
        if new:
            known |= trace.find_areas(http.get(src["areas_url"], timeout=300).content, new)
        for i, c in enumerate(cities):
            area = known[c["id"]]
            if not area:
                failed.append(f"{c['name']} (no matching urban area)")
                continue
            try:
                got = trace.fetch(src["url"], area["id"], date.today().year)
                path, old = where(c), read(where(c))
                if old and old["data"]["area"] != area:
                    path.unlink()
                save_fetch(path, source="trace", url=src["url"], data_through=str(got["year"]), data=dict(area=area, **got),
                           lat=c["lat"], lon=c["lon"])
            except FAILURES as e:
                failed.append(f"{c['name']} ({type(e).__name__}: {str(e)[:60]})")
                if len(failed) == i + 1 >= 3:
                    raise BadData(f"stopped after 3 failures in a row: {e}") from e
            time.sleep(pause)
    except Exception as e:
        report.note("trace", e)
        return
    report.note("trace", f"not available for {', '.join(failed)}" if failed else None)


def build(cities: list[dict], paths: Paths, sources: dict, report: Report, demo: bool = False) -> None:
    """Rebuild public/data from data/raw. Needs no network."""
    pub, flag = paths.public, ({"demo": True} if demo else {})
    raw = {k: read(paths.raw / f"{k}.json") for k in ("roni", "oni", "dmi", "nao", "sam", "igcc", "chirps", "forest", "water", *planet.PARSERS)}

    def meta(f: dict | None) -> dict | None:
        return f and {k: f[k] for k in ("url", "fetched_at", "data_through")}

    rows = []
    if raw["roni"]:
        roni = raw["roni"]["data"]
        oni = {(r["season"], r["year"]): r["value"] for r in (raw["oni"] or {"data": []})["data"]}
        rows = [dict(season=r["season"], year=r["year"], roni=r["value"], oni=oni.get((r["season"], r["year"])), phase=p)
                for r, p in zip(roni, classify([r["value"] for r in roni]))]
        write(pub / "enso.json", dict(schema_version=SCHEMA_VERSION, **flag, roni=meta(raw["roni"]),
                                      oni=meta(raw["oni"]), provisional=2, seasons=rows))
    volcano = []
    if raw["igcc"]:
        d = raw["igcc"]["data"]
        volcano = volcanic_years([r for r in d["volcanic_forcing"] if r[0] >= power.START])
        write(pub / "global.json", dict(schema_version=SCHEMA_VERSION, **flag, igcc=meta(raw["igcc"]),
                                        volcanic_years=volcano, **{k: v for k, v in d.items() if k != "volcanic_forcing"}))

    index_data = {k: raw[k]["data"] for k in ("dmi", "nao", "sam") if raw[k]}
    if index_data:  # the site tests any town in the reader's browser, and needs these for it
        write(pub / "indices.json", dict(schema_version=SCHEMA_VERSION, **flag, data=index_data))
    if world := {k: raw[k]["data"] for k in planet.PARSERS if raw[k]}:
        write(pub / "planet.json", dict(schema_version=SCHEMA_VERSION, **flag, **world))
    for key in ("forest", "water"):
        if raw[key]:
            write(pub / f"{key}.json", dict(schema_version=SCHEMA_VERSION, **flag, **meta(raw[key]), **raw[key]["data"]))
    listing, globe, counts = [], [], {"power": 0, "era5": 0, "ghcn": 0, "chirps": 0, "trace": 0}
    keep = {f"{c['id']}.json" for c in cities}
    for old in (pub / "cities").glob("*.json"):
        if old.name not in keep:
            old.unlink()
    for city in cities:
        p, e, g, x = (read(paths.raw / k / f"{city['id']}.json") for k in PER_CITY)
        place = (city["lat"], city["lon"])
        p = p if p and (p["lat"], p["lon"]) == place else None
        e = e if e and (e["lat"], e["lon"]) == place else None
        g = g if g and (g["lat"], g["lon"]) == place else None
        x = x if x and (x["lat"], x["lon"]) == place else None
        rain3 = chirps.series(raw["chirps"]["data"], city) if raw["chirps"] else None
        ready = bool(p and rows and raw["igcc"])
        listing.append(dict(city, ready=ready))
        if not ready:
            (pub / "cities" / f"{city['id']}.json").unlink(missing_ok=True)
            continue
        counts["power"] += 1
        counts["era5"] += bool(e)
        counts["ghcn"] += bool(g)
        counts["chirps"] += bool(rain3)
        counts["trace"] += bool(x)
        result = analyse_city(city, p["data"], e and e["data"], rows, index_data, volcano, g and g["data"], rain3)
        clean = {m: v for m, v in p["data"]["rain"].items() if m not in result["rain"]["removed"]}
        globe.append(globe_entry(city, dict(p["data"], rain=clean), result))
        write(pub / "cities" / f"{city['id']}.json", round_floats(dict(
            schema_version=SCHEMA_VERSION, **flag, power=dict(meta(p), **p.get("details", {})), era5=meta(e), ghcn=meta(g), chirps=meta(raw["chirps"]) if rain3 else None,
            emissions=x and dict(meta(x), **x["data"]),
            volcanic_years=volcano, **result)))
    if globe:
        write(pub / "globe.json", round_floats(dict(schema_version=SCHEMA_VERSION, **flag, start=power.START, cities=globe)))
    else:
        (pub / "globe.json").unlink(missing_ok=True)
    write(pub / "cities.json", dict(schema_version=SCHEMA_VERSION, **flag, cities=listing))

    status = {}
    for key in ALL:
        entry = dict(name=sources[key]["name"], terms=sources[key]["terms"], terms_url=sources[key]["terms_url"],
                     source_url=sources[key]["url"], **{k: v for k, v in report.sources.get(key, {}).items()
                                                      if k in ("last_checked", "ok", "error")})
        if key in PER_CITY:
            files = [f for c in cities if (f := read(paths.raw / key / f"{c['id']}.json"))]
            entry |= dict(cities=len(files), cities_total=len(cities))
            if files:
                entry |= dict(fetched_at=min(f["fetched_at"] for f in files), data_through=(max if key == "ghcn" else min)(f["data_through"] for f in files))
        elif raw[key]:
            entry |= dict(fetched_at=raw[key]["fetched_at"], data_through=raw[key]["data_through"])
            if key == "chirps":
                entry |= dict(cities=counts["chirps"], cities_total=len(cities))
        status[key] = entry
    write(pub / "status.json", dict(schema_version=SCHEMA_VERSION, **flag, sources=status))
    print(f"Built {counts['power']} of {len(cities)} cities, {counts['era5']} cross-checked with ERA5, {counts['ghcn']} with a station search, {counts['chirps']} with CHIRPS, {counts['trace']} with emissions")


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--offline", action="store_true")
    ap.add_argument("--only", default=",".join(ALL))
    ap.add_argument("--era5-limit", type=int, default=20)
    ap.add_argument("--chirps-minutes", type=float, default=25)
    args = ap.parse_args(argv)
    wanted = [] if args.offline else args.only.split(",")
    if FIRST_RELEASE <= set(wanted):
        wanted = list(ALL)
    if unknown := set(wanted) - set(ALL):
        ap.error(f"unknown source: {', '.join(unknown)}")
    paths, sources, cities = DEFAULT_PATHS, load_sources(), load_cities()
    report = Report(read(paths.public / "status.json"))
    for key in wanted:
        if key == "power":
            fetch_power(sources[key], cities, paths, report)
        elif key == "chirps":
            fetch_chirps(sources[key], cities, paths, report, args.chirps_minutes)
        elif key == "water":
            fetch_water(sources[key], paths, report)
        elif key == "trace":
            fetch_trace(sources[key], cities, paths, report)
        elif key == "ghcn":
            fetch_ghcn(sources[key], cities, paths, report)
        elif key == "era5":
            fetch_era5(sources[key], cities, paths, report, args.era5_limit)
        else:
            try:
                fetch_single(key, sources[key], paths)
                report.note(key)
            except FAILURES as e:
                report.note(key, e)
    build(cities, paths, sources, report)


if __name__ == "__main__":
    main()
