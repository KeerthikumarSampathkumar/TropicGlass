"""Turn fetched data into the per-city results the site shows."""
from __future__ import annotations

from statistics import median

from . import stats
from .seasons import SEASONS, annual, days, seasonal

MIN_GROUP = 8  # years needed in each group before we compare
MIN_GROUP_NO_VOLCANO = 5
MIN_TREND_YEARS = 30
MIN_CORR_YEARS = 25
DRY_MM = 30  # a neutral-year season drier than this gets no rainfall comparison
ALPHA = 0.05
# Stricter for the season tests: 36 overlapping tests gave 8% false alarms at 0.05
# on random data. At 0.03 about 5% of cities are flagged. See scripts/false_alarms.py.
SEASON_ALPHA = 0.03
VOLCANIC_LIMIT = -0.5  # W/m2, annual mean
RAIN_JUMP_YEAR = 1988  # first full year after the 1987 satellite change in MERRA-2
BASELINE = (1991, 2020)
MIN_BASELINE_YEARS = 25
MAX_IMPOSSIBLE = 10  # months
DRY_YEAR_MM = 100
MIN_CALIBRATION = 240  # months
OTHER_INDICES = ("dmi", "nao", "sam")


def volcanic_years(forcing: list[list[float]]) -> list[int]:
    return [int(y) for y, v in forcing if v < VOLCANIC_LIMIT]


def _excludes_zero(r: dict) -> bool:
    return r["low"] > 0 or r["high"] < 0


def _groups(values: dict[int, float], phase: dict[int, str], skip=()) -> dict[str, list[float]]:
    g = {"el_nino": [], "la_nina": [], "neutral": []}
    for y, v in values.items():
        if phase.get(y) in g and y not in skip:
            g[phase[y]].append(v)
    return g


def _compare(groups, phase, variable, minimum):
    a, b = groups[phase], groups["neutral"]
    if min(len(a), len(b)) < minimum:
        return None
    if variable == "rain" and sum(b) / len(b) < DRY_MM:
        return None
    return stats.difference(a, b)


def _link(values, roni, volcano_years, second, third=None) -> dict | None:
    """Does the season move with the strength of El Niño and La Niña, using every year?

    Rank correlation with RONI after removing the long-term trend from both.
    """
    def corr(v, skip=()):
        years = [y for y in v if y in roni and y not in skip]
        if len(years) < MIN_CORR_YEARS:
            return None
        return stats.partial_rank_correlation([roni[y] for y in years], [v[y] for y in years], [years])

    res = corr(values)
    if res is None:
        return None
    quiet, other = corr(values, volcano_years), corr(second) if second else None
    res["volcano_check"] = "not_possible" if quiet is None else (
        "holds" if quiet["r"] * res["r"] > 0 and abs(quiet["r"]) >= abs(res["r"]) / 2 else "weakens")
    res["second_check"] = "not_available" if other is None else (
        "agrees" if other["r"] * res["r"] > 0 and _excludes_zero(other) else "does_not_confirm")
    other = corr(third) if third else None
    if other:
        res["third_check"] = "agrees" if other["r"] * res["r"] > 0 and _excludes_zero(other) else "does_not_confirm"
    return res


def compare_seasons(series, variable, phases, volcano_years, second=None, roni=None, third=None) -> list[dict]:
    """El Niño and La Niña against neutral years, for all 12 seasons, plus one
    overall link per season if `roni` is given. All tests share one correction.

    `second` is the same variable from the other dataset, used only as a check.
    """
    out, tests = [], []
    for season in SEASONS:
        values = seasonal(series, season, variable)
        used = stats.detrend(values) if variable == "temp" else values
        phase = phases[season]
        groups = _groups(used, phase)
        base = groups["neutral"]
        neutral_mean = sum(base) / len(base) if base else None
        row = dict(
            season=season,
            years=[[y, round(values[y], 2), round(used[y], 2), phase.get(y)] for y in values],
            n={k: len(v) for k, v in groups.items()},
            neutral_mean=neutral_mean,
        )
        second_groups, sv = None, None
        if second:
            sv = seasonal(second, season, variable)
            second_groups = _groups(stats.detrend(sv) if variable == "temp" else sv, phase)
        dry = variable == "rain" and (neutral_mean or 0) < DRY_MM
        third_values = third_groups = None
        if third:
            third_values = seasonal(third, season, variable)
            third_groups = _groups(third_values, phase)
        link = _link(values, roni[season], volcano_years, sv, third_values) if roni and not dry else None
        row["link"] = link or dict(status="too_dry" if dry else "too_few")
        if link:
            tests.append(link)
        for p in ("el_nino", "la_nina"):
            if min(len(groups[p]), len(base)) < MIN_GROUP:
                row[p] = dict(status="too_few")
                continue
            if variable == "rain" and neutral_mean < DRY_MM:
                row[p] = dict(status="too_dry")
                continue
            res = stats.difference(groups[p], base)
            res["p"] = stats.permutation_p(groups[p], base)
            if variable == "rain":
                res["percent"] = {k: 100 * res[k] / neutral_mean for k in ("diff", "low", "high")}

            quiet = _compare(_groups(used, phase, volcano_years), p, variable, MIN_GROUP_NO_VOLCANO)
            if quiet is None:
                res["volcano_check"] = "not_possible"
            else:
                # Holds if the direction is the same and at least half the size remains.
                res["volcano_check"] = "holds" if quiet["diff"] * res["diff"] > 0 and abs(quiet["diff"]) >= abs(res["diff"]) / 2 else "weakens"
            other = _compare(second_groups, p, variable, MIN_GROUP) if second_groups else None
            if other is None:
                res["second_check"] = "not_available"
            else:
                res["second_check"] = "agrees" if other["diff"] * res["diff"] > 0 and _excludes_zero(other) else "does_not_confirm"
                res["second"] = other
            other = _compare(third_groups, p, variable, MIN_GROUP) if third_groups else None
            if other:
                res["third_check"] = "agrees" if other["diff"] * res["diff"] > 0 and _excludes_zero(other) else "does_not_confirm"
                res["third"] = other
            row[p] = res
            tests.append(res)
        out.append(row)
    for res, q in zip(tests, stats.benjamini_hochberg([t["p"] for t in tests])):
        res["q"] = q
        res["status"] = _verdict(q <= SEASON_ALPHA and _excludes_zero(res), res["volcano_check"] == "weakens" or res.get("third_check") == "does_not_confirm", res["second_check"])
    return out


def _verdict(found: bool, weakened: bool, second: str) -> str:
    if not found:
        return "no_signal"
    if weakened or second == "does_not_confirm":
        return "mixed"
    return "signal" if second == "agrees" else "signal_unchecked"


def city_trend(series, variable, second=None, station=None, third=None) -> dict:
    values = annual(series, variable)
    out = dict(years=[[y, round(v, 2)] for y, v in values.items()])
    if third:
        out["third_years"] = [[y, round(v, 2)] for y, v in annual(third, variable).items()]
    if second:
        out["second_years"] = [[y, round(v, 2)] for y, v in annual(second, variable).items()]
    if len(values) < MIN_TREND_YEARS:
        return out | dict(status="too_few", n=len(values))
    t = stats.trend(values)
    weakened, check = False, "not_available"
    if variable == "rain":
        later = {y: v for y, v in values.items() if y >= RAIN_JUMP_YEAR}
        since = stats.trend(later)
        weakened = since["slope"] * t["slope"] <= 0 or abs(since["slope"]) < abs(t["slope"]) / 2
        t["since_1988"] = since
    sv = annual(second, variable) if second else {}
    if len(sv) >= MIN_TREND_YEARS:
        s = stats.trend(sv)
        t["second"] = s
        similar = s["slope"] * t["slope"] > 0 and 0.5 <= s["slope"] / t["slope"] <= 2
        check = "agrees" if similar and _excludes_zero(s) else "does_not_confirm"
    t["second_check"] = check
    tv = annual(third, variable) if third else {}
    if len(tv) >= MIN_TREND_YEARS:
        s = stats.trend(tv)
        t["third"] = s
        ok = s["slope"] * t["slope"] > 0 and 0.5 <= s["slope"] / t["slope"] <= 2 and _excludes_zero(s)
        t["third_check"] = "agrees" if ok else "does_not_confirm"
        weakened = weakened or not ok
    if station and "trend" in station:
        # A station can only make us more careful. City heat makes station warming
        # larger than an area average, so for temperature only the direction counts.
        a, b = station["trend"]["station"]["slope"], station["trend"]["nasa"]["slope"]
        agrees = a * b > 0 and (variable == "temp" or 0.5 <= b / a <= 2)
        t["station_check"] = "agrees" if agrees else "does_not_confirm"
        weakened = weakened or not agrees
    t["status"] = _verdict(_excludes_zero(t), weakened, check)
    return out | t


def impossible_months(rain, power, era5) -> list[str]:
    """Station totals that must be typing errors, such as a lost decimal point.

    Over five times both NASA and ERA5, and over 300 mm above both. A real flood
    can beat one model by that much, but hardly two. Needs both to judge.
    """
    out = []
    for m, v in rain.items():
        if m in power and m in era5:
            top = max(power[m], era5[m])
            if v > 5 * top and (v - top) * days(m) > 300:
                out.append(m)
    return out


def broken_nasa_months(power, era5, chirps) -> list[str]:
    """NASA rainfall months that two other datasets and NASA's own record all contradict.

    Over three times ERA5, CHIRPS and NASA's median for that calendar month, and
    over 300 mm above both of the others.
    """
    usual = {}
    for m, v in power.items():
        usual.setdefault(m[5:], []).append(v)
    out = []
    for m, v in power.items():
        if m in era5 and m in chirps:
            top = max(era5[m], chirps[m])
            if v > 3 * top and (v - top) * days(m) > 300 and v > 3 * median(usual[m[5:]]):
                out.append(m)
    return out


def screen_station(station: dict | None, power, era5) -> dict | None:
    """Drop impossible months. Drop the whole station if it has many: smaller errors
    of the same kind are then likely, and we could not see them."""
    if not station or not era5:
        return station
    bad = impossible_months(station["data"], power, era5)
    if len(bad) >= MAX_IMPOSSIBLE:
        return None
    return dict(station, removed=len(bad), data={m: v for m, v in station["data"].items() if m not in bad})


def compare_station(station: dict | None, series, variable) -> dict | None:
    """How well do NASA's months follow a real station's?"""
    if not station:
        return None
    ours = {m: v for m, v in station["data"].items() if m in series}
    pairs = {c: [m for m in ours if m[5:] == c] for c in (f"{i:02d}" for i in range(1, 13))}
    if len(ours) < 120 or any(len(v) < 5 for v in pairs.values()):
        return None
    a, b = [], []  # departures from each calendar month's own average
    for ms in pairs.values():
        ma, mb = sum(ours[m] for m in ms) / len(ms), sum(series[m] for m in ms) / len(ms)
        a += [ours[m] - ma for m in ms]
        b += [series[m] - mb for m in ms]
    r = stats.correlation(a, b)
    sa, sb = sum(ours.values()) / len(ours), sum(series[m] for m in ours) / len(ours)
    years = annual(station["data"], variable)
    out = dict({k: station[k] for k in ("id", "name", "km", "elevation_m")}, r=r, n=len(ours), start=min(ours), end=max(ours),
               match="close" if r >= 0.8 else "partly" if r >= 0.5 else "poor",
               removed=station.get("removed", 0), **_bias(sa, sb, variable),
               years=[[y, round(v, 2)] for y, v in years.items()])
    if len(years) >= MIN_TREND_YEARS:
        nasa = annual(series, variable)
        same = {y: nasa[y] for y in years if y in nasa}
        out["trend"] = dict(station=stats.trend(years), nasa=stats.trend(same))
    return out


def _bias(station: float, nasa: float, variable: str) -> dict:
    if variable == "temp":
        return dict(bias=nasa - station, bias_unit="degrees")
    if station * 365.25 < DRY_YEAR_MM:  # percentages of almost nothing mislead
        return dict(bias=(nasa - station) * 365.25, bias_unit="mm")
    return dict(bias=100 * (nasa / station - 1), bias_unit="percent")


def other_patterns(series, variable, roni, indices) -> list[dict]:
    """Do other climate patterns go with this city's seasons, beyond ENSO and the trend?

    Also: is there still an ENSO link once the Indian Ocean Dipole is allowed for?
    """
    out, groups = [], {"other": [], "enso_given_iod": []}
    for season in SEASONS:
        values = seasonal(series, season, variable)
        if variable == "rain" and values and sum(values.values()) / len(values) < DRY_MM:
            continue
        monthly = {k: seasonal(v, season, "index") for k, v in indices.items()}
        jobs = [(k, "other", k, "roni") for k in OTHER_INDICES if k in monthly]
        if "dmi" in monthly:
            jobs.append(("roni_given_dmi", "enso_given_iod", "roni", "dmi"))
        sources = {**monthly, "roni": roni[season]}
        for name, family, target, control in jobs:
            years = [y for y in values if y in sources[target] and y in sources[control]]
            if len(years) < MIN_CORR_YEARS:
                continue
            res = stats.partial_rank_correlation(
                [sources[target][y] for y in years], [values[y] for y in years],
                [[sources[control][y] for y in years], years])
            res |= dict(season=season, index=name)
            groups[family].append(res)
            out.append(res)
    for family in groups.values():
        for res, q in zip(family, stats.benjamini_hochberg([r["p"] for r in family])):
            res["q"] = q
            res["status"] = "signal" if q <= ALPHA else "no_signal"
    return out


def by_season(rows: list[dict], key: str) -> dict[str, dict[int, object]]:
    out = {s: {} for s in SEASONS}
    for r in rows:
        if r.get(key) is not None:
            out[r["season"]][r["year"]] = r[key]
    return out


def station_links(station: dict | None, variable, roni) -> list[dict]:
    """The El Niño test on the station's own record. Shown beside the verdicts, not used in them."""
    if not station:
        return []
    out = []
    for season in SEASONS:
        values = seasonal(station["data"], season, variable)
        if not values or (variable == "rain" and sum(values.values()) / len(values) < DRY_MM):
            continue
        years = [y for y in values if y in roni[season]]
        if len(years) >= MIN_CORR_YEARS:
            res = stats.partial_rank_correlation([roni[season][y] for y in years], [values[y] for y in years], [years])
            out.append(dict(res, season=season))
    for res, q in zip(out, stats.benjamini_hochberg([r["p"] for r in out])):
        res["q"] = q
        res["status"] = "signal" if q <= SEASON_ALPHA else "no_signal"
    return out


def calibrate(temp: dict[str, float], station: dict | None, era5: dict | None) -> tuple[dict[str, float], dict | None]:
    """Shift NASA's temperatures so their average matches the station, or ERA5 where there is none.

    NASA's area can sit hundreds of metres above or below the city. One constant is
    added to every month, so trends, differences and El Niño results do not change.
    """
    for kind, ref in (("station", station and station["data"]), ("era5", era5)):
        both = [m for m in ref if m in temp] if ref else []
        if len(both) >= MIN_CALIBRATION:
            shift = sum(ref[m] - temp[m] for m in both) / len(both)
            return {m: v + shift for m, v in temp.items()}, dict(to=kind, shift=shift, n=len(both))
    return temp, None


def analyse_city(city, power, era5, enso_rows, indices, volcano_years, stations=None, chirps=None) -> dict:
    broken = broken_nasa_months(power["rain"], era5["rain"], chirps) if era5 and chirps else []
    power = dict(power, rain={m: v for m, v in power["rain"].items() if m not in broken})
    phases, roni = by_season(enso_rows, "phase"), by_season(enso_rows, "roni")
    result = dict(city=city)
    for v in ("temp", "rain"):
        series, second = power[v], era5[v] if era5 else None
        third = chirps if v == "rain" else None
        near = stations[v] if stations else None
        if v == "rain":
            near = screen_station(near, series, second)
        station = compare_station(near, series, v)
        if station:
            station["links"] = station_links(near, v, roni)
            finer = compare_station(near, third, v) if third else None
            if finer:
                station["third_r"] = finer["r"]
        calibration = None
        if v == "temp":
            series, calibration = calibrate(series, near, second)
        result[v] = dict(
            trend=city_trend(series, v, second, station, third),
            seasons=compare_seasons(series, v, phases, volcano_years, second, roni, third),
            patterns=other_patterns(series, v, roni, indices),
            station=station,
        )
        if calibration:
            result[v]["calibration"] = calibration
    result["rain"]["removed"] = broken
    return result


def departures(series, variable) -> list[int | None]:
    """Every season since 1981 against the same season's 1991-2020 average.

    Temperature in tenths of a degree, rainfall in percent. None where data is
    missing or the season is too dry for a percentage.
    """
    by = {s: seasonal(series, s, variable) for s in SEASONS}
    base = {}
    for s, v in by.items():
        ref = [x for y, x in v.items() if BASELINE[0] <= y <= BASELINE[1]]
        base[s] = sum(ref) / len(ref) if len(ref) >= MIN_BASELINE_YEARS else None
    last = max(int(m[:4]) for m in series)
    out = []
    for y in range(1981, last + 1):
        for s in SEASONS:
            v, b = by[s].get(y), base[s]
            if v is None or b is None or (variable == "rain" and b < DRY_MM):
                out.append(None)
            else:
                out.append(round(10 * (v - b)) if variable == "temp" else round(100 * (v / b - 1)))
    return out


def globe_entry(city, power, result) -> dict:
    """The little the globe needs, so the home page does not load every city file."""
    t = result["temp"]["trend"]
    return dict(
        id=city["id"], temp=departures(power["temp"], "temp"), rain=departures(power["rain"], "rain"),
        warming=dict(slope=t.get("slope"), status=t["status"]),
        link=[dict(r=r["link"].get("r"), status=r["link"]["status"]) for r in result["rain"]["seasons"]],
    )


def round_floats(obj, digits: int = 4):
    if isinstance(obj, float):
        return round(obj, digits)
    if isinstance(obj, dict):
        return {k: round_floats(v, digits) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [round_floats(v, digits) for v in obj]
    return obj
