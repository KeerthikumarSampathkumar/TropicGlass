import numpy as np
import pytest
from scipy import stats as sp

from pipeline import stats
from pipeline.analyse import city_trend, compare_seasons, departures, volcanic_years
from pipeline.phases import classify
from pipeline.seasons import SEASONS, annual, months, seasonal


def test_seasons_cross_the_year_end():
    assert months("DJF", 1998) == ["1997-12", "1998-01", "1998-02"]
    assert months("NDJ", 1998) == ["1998-11", "1998-12", "1999-01"]
    assert months("JJA", 1998) == ["1998-06", "1998-07", "1998-08"]


def test_rain_is_a_total_temperature_is_day_weighted_and_leap_years_count():
    s = {"2019-12": 1.0, "2020-01": 1.0, "2020-02": 1.0}
    assert seasonal(s, "DJF", "rain") == {2020: 31 + 31 + 29}
    t = {"2020-12": 0.0, "2021-01": 0.0, "2021-02": 9.0}
    assert seasonal(t, "DJF", "temp")[2021] == pytest.approx(9 * 28 / 90)


def test_missing_months_leave_a_gap():
    s = {f"{y}-{m:02d}": 1.0 for y in (2000, 2001) for m in range(1, 13)}
    assert list(seasonal(s, "DJF", "rain")) == [2001]  # no Dec 1999
    assert list(seasonal(s, "NDJ", "rain")) == [2000]  # no Jan 2002
    del s["2001-06"]
    assert list(annual(s, "rain")) == [2000]


def test_enso_events_need_five_seasons_in_a_row():
    assert classify([0.5] * 5 + [0]) == ["el_nino"] * 5 + ["neutral"]
    assert classify([0.5] * 4 + [0]) == ["brief"] * 4 + ["neutral"]
    assert classify([-0.6] * 5) == ["la_nina"] * 5
    assert classify([0, 0.9, 0.9]) == ["neutral", "developing", "developing"]
    assert classify([0.9] * 3 + [-0.9] * 5) == ["brief"] * 3 + ["la_nina"] * 5


def test_threshold_uses_values_rounded_to_one_decimal():
    assert classify([0.45] * 5) == ["el_nino"] * 5
    assert classify([0.44] * 5) == ["neutral"] * 5
    assert classify([-0.45] * 5) == ["la_nina"] * 5


def test_difference_matches_scipy_welch():
    a, b = [3, 4, 6, 8, 9.5], [1, 2, 2.5, 3, 5, 4]
    ci = sp.ttest_ind(a, b, equal_var=False).confidence_interval(0.95)
    d = stats.difference(a, b)
    assert (d["low"], d["high"]) == pytest.approx((ci.low, ci.high))


def test_permutation_matches_scipy():
    rng = np.random.default_rng(1)
    a, b = rng.normal(0.8, 1, 10), rng.normal(0, 1, 14)
    want = sp.permutation_test((a, b), lambda x, y, axis: x.mean(axis) - y.mean(axis), vectorized=True,
                               n_resamples=20000, rng=2).pvalue
    assert stats.permutation_p(a, b) == pytest.approx(want, abs=0.012)


def test_false_discovery_matches_scipy():
    p = [0.01, 0.04, 0.03, 0.2, 0.9]
    assert stats.benjamini_hochberg(p) == pytest.approx(list(sp.false_discovery_control(p)))


def test_trend_recovers_a_slope_and_widens_for_autocorrelation():
    rng = np.random.default_rng(3)
    t = stats.trend({y: 0.03 * y + e for y, e in zip(range(1981, 2026), rng.normal(0, 0.2, 45))})
    assert t["low"] < 0.3 < t["high"]
    e = [0.0]
    for _ in range(44):
        e.append(0.8 * e[-1] + rng.normal())
    red = dict(zip(range(1981, 2026), e))
    plain = sp.theilslopes(list(red.values()), list(red))
    wide = stats.trend(red)
    assert wide["high"] - wide["low"] > 10 * (plain.high_slope - plain.low_slope) * 1.3


def test_partial_correlation_removes_a_shared_driver():
    rng = np.random.default_rng(4)
    enso = rng.normal(size=300)
    iod, rain = enso + rng.normal(0, 0.3, 300), enso + rng.normal(0, 0.3, 300)
    assert sp.spearmanr(iod, rain).statistic > 0.8
    assert abs(stats.partial_rank_correlation(iod, rain, [enso])["r"]) < 0.2


YEARS = range(1981, 2026)
PHASE = {y: ("el_nino", "la_nina", "neutral")[y % 3] for y in YEARS}
PHASES = {s: PHASE for s in SEASONS}


def city(effect, rain=3.0, slope=0.0, seed=5):
    rng = np.random.default_rng(seed)
    bump = {"el_nino": effect, "la_nina": 0, "neutral": 0}
    return {f"{y}-{m:02d}": max(0.0, rain * (1 + bump[PHASE[y]] + rng.normal(0, 0.1)) + slope * (y - 1981))
            for y in YEARS for m in range(1, 13)}


def test_a_real_difference_is_found_and_noise_is_not():
    s = compare_seasons(city(0.5), "rain", PHASES, [])
    assert s[6]["el_nino"]["status"] == "signal_unchecked"
    assert s[6]["el_nino"]["percent"]["diff"] == pytest.approx(50, abs=12)
    assert all(r[p]["status"] == "no_signal" for r in compare_seasons(city(0), "rain", PHASES, []) for p in ("el_nino", "la_nina"))


def test_second_dataset_can_confirm_or_downgrade():
    assert compare_seasons(city(0.5), "rain", PHASES, [], city(0.5, seed=6))[6]["el_nino"]["status"] == "signal"
    assert compare_seasons(city(0.5), "rain", PHASES, [], city(0, seed=6))[6]["el_nino"]["status"] == "mixed"


def test_effect_that_comes_only_from_volcano_years_is_downgraded():
    s = city(0)
    volcano = [y for y in YEARS if PHASE[y] == "el_nino"][:6]
    for k in s:
        if int(k[:4]) in volcano:
            s[k] *= 2.0
    r = compare_seasons(s, "rain", PHASES, volcano)[6]["el_nino"]
    assert r["volcano_check"] == "weakens" and r["status"] in ("mixed", "no_signal")


def test_warming_is_not_mistaken_for_el_nino():
    late = {y: "el_nino" if y > 2010 else "neutral" for y in YEARS}
    warm = {f"{y}-{m:02d}": 20 + 0.05 * (y - 1981) + np.random.default_rng(y * 13 + m).normal(0, 0.3)
            for y in YEARS for m in range(1, 13)}
    out = compare_seasons(warm, "temp", {s: late for s in SEASONS}, [])
    assert all(r["el_nino"]["status"] == "no_signal" for r in out)


def test_small_groups_and_dry_seasons_are_refused():
    few = {y: "el_nino" if y < 1988 else "neutral" for y in YEARS}
    assert compare_seasons(city(0.5), "rain", {s: few for s in SEASONS}, [])[6]["el_nino"] == {"status": "too_few"}
    assert compare_seasons(city(0.5, rain=0.1), "rain", PHASES, [])[6]["el_nino"] == {"status": "too_dry"}


def test_rain_trend_caused_by_the_1987_jump_is_downgraded():
    s = {k: v * (0.6 if int(k[:4]) < 1988 else 1) for k, v in city(0).items()}
    assert city_trend(s, "rain")["status"] in ("mixed", "no_signal")


def test_volcanic_years():
    assert volcanic_years([[1991, -0.53], [1992, -1.7], [2022, -0.04]]) == [1991, 1992]


def test_overall_link_uses_strength_and_shares_the_correction():
    rng = np.random.default_rng(8)
    roni = {s: {y: float(rng.normal()) for y in YEARS} for s in SEASONS}
    phase = {s: {y: "neutral" for y in YEARS} for s in SEASONS}  # no group comparison possible
    linked = {f"{y}-{m:02d}": max(0.0, 3 + roni["JJA"][y] + rng.normal(0, 0.3)) for y in YEARS for m in range(1, 13)}
    row = compare_seasons(linked, "rain", phase, [], None, roni)[6]
    assert row["link"]["r"] > 0.7 and row["link"]["status"] == "signal_unchecked"
    assert row["el_nino"]["status"] == "too_few"
    noise = {k: float(rng.gamma(4, 1)) for k in linked}
    assert all(r["link"]["status"] == "no_signal" for r in compare_seasons(noise, "rain", phase, [], None, roni))


def test_trend_is_mixed_when_datasets_differ_a_lot_in_size():
    rng = np.random.default_rng(9)
    make = lambda slope: {f"{y}-{m:02d}": 4 + slope * (y - 1981) + rng.normal(0, 0.1) for y in YEARS for m in range(1, 13)}
    assert city_trend(make(0.05), "rain", make(0.045))["status"] == "signal"
    assert city_trend(make(0.05), "rain", make(0.015))["status"] == "mixed"


def test_departures_compare_with_1991_2020_and_keep_gaps():
    s = {f"{y}-{m:02d}": 10.0 for y in YEARS for m in range(1, 13)}
    for m in ("2025-06", "2025-07", "2025-08"):
        s[m] = 12.0
    d = departures(s, "temp")
    assert d[(2025 - 1981) * 12 + 6] == 20 and d[(2024 - 1981) * 12 + 6] == 0
    assert d[0] is None  # Dec 1980 is not in the data
    assert all(v is None for v in departures({k: 0.1 for k in s}, "rain"))
