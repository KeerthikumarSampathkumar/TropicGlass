"""Turn fetched data into the per-city results the site shows."""
from __future__ import annotations

from . import stats
from .seasons import SEASONS, annual, seasonal

MIN_GROUP = 8  # years needed in each group before we compare
MIN_GROUP_NO_VOLCANO = 5
MIN_TREND_YEARS = 30
MIN_CORR_YEARS = 25
DRY_MM = 30  # a neutral-year season drier than this gets no rainfall comparison
ALPHA = 0.05
VOLCANIC_LIMIT = -0.5  # W/m2, annual mean
RAIN_JUMP_YEAR = 1988  # first full year after the 1987 satellite change in MERRA-2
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


def compare_seasons(series, variable, phases, volcano_years, second=None) -> list[dict]:
    """El Niño and La Niña against neutral years, for all 12 seasons.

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
        second_groups = None
        if second:
            sv = seasonal(second, season, variable)
            second_groups = _groups(stats.detrend(sv) if variable == "temp" else sv, phase)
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
            row[p] = res
            tests.append(res)
        out.append(row)
    for res, q in zip(tests, stats.benjamini_hochberg([t["p"] for t in tests])):
        res["q"] = q
        res["status"] = _verdict(q <= ALPHA and _excludes_zero(res), res["volcano_check"] == "weakens", res["second_check"])
    return out


def _verdict(found: bool, weakened: bool, second: str) -> str:
    if not found:
        return "no_signal"
    if weakened or second == "does_not_confirm":
        return "mixed"
    return "signal" if second == "agrees" else "signal_unchecked"


def city_trend(series, variable, second=None) -> dict:
    values = annual(series, variable)
    out = dict(years=[[y, round(v, 2)] for y, v in values.items()])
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
        check = "agrees" if s["slope"] * t["slope"] > 0 and _excludes_zero(s) else "does_not_confirm"
    t["second_check"] = check
    t["status"] = _verdict(_excludes_zero(t), weakened, check)
    return out | t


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


def analyse_city(city, power, era5, enso_rows, indices, volcano_years) -> dict:
    phases, roni = by_season(enso_rows, "phase"), by_season(enso_rows, "roni")
    result = dict(city=city)
    for v in ("temp", "rain"):
        second = era5[v] if era5 else None
        result[v] = dict(
            trend=city_trend(power[v], v, second),
            seasons=compare_seasons(power[v], v, phases, volcano_years, second),
            patterns=other_patterns(power[v], v, roni, indices),
        )
    return result


def round_floats(obj, digits: int = 4):
    if isinstance(obj, float):
        return round(obj, digits)
    if isinstance(obj, dict):
        return {k: round_floats(v, digits) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [round_floats(v, digits) for v in obj]
    return obj
