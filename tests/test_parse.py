"""The fixtures are short, hand-made samples in each provider's format. They are
for testing the parsers only and are never shown on the site."""
import pytest
import requests

from pipeline.sources import enso, era5, igcc, indices, power
from pipeline.store import BadData

RONI = "SEAS   YR  ANOM\nDJF  1950 -1.19\nJFM  1950 -1.08\n"
ONI = "SEAS  YR   TOTAL   ANOM\n  DJF 1950  25.01  -1.32\n  JFM 1950  25.36  -1.20\n"


def test_enso_reads_both_layouts():
    assert enso.parse(RONI)[1] == {"season": "JFM", "year": 1950, "value": -1.08}
    assert enso.parse(ONI)[0]["value"] == -1.32  # the anomaly, not the total
    assert enso.through(enso.parse(RONI)) == "1950-02"


@pytest.mark.parametrize("text", [
    "", "<html>Service unavailable</html>", RONI + "FMA 1950\n",
    RONI + "MAM 1950 0.1\n",  # FMA is missing
    RONI + "FMA 1950 -99.9\n",
])
def test_enso_rejects_bad_files(text):
    with pytest.raises(BadData):
        enso.parse(text)


def test_year_table_handles_a_short_current_year_and_missing_values():
    full = "\n".join(f"{y}" + " 0.5" * 12 for y in range(1979, 2000))
    out = indices.parse_year_table("  Jan Feb\n" + full + "\n2000 0.1 -99.90 0.3\n")
    assert out["2000-01"] == 0.1 and out["2000-03"] == 0.3
    assert "2000-02" not in out and "2000-04" not in out
    with pytest.raises(BadData):
        indices.parse_year_table("<html></html>")


def test_dmi():
    rows = "\n".join(f"{y} {m} 0.7 0.1 0.6" for y in range(1950, 1975) for m in range(1, 13))
    assert indices.parse_dmi("  Year   Month     WTIO      SETIO       DMI\n\n" + rows)["1950-01"] == 0.6
    with pytest.raises(BadData):
        indices.parse_dmi(rows)


def payload(**over):
    p = {"header": {"fill_value": -999.0, "api": {"version": "v2"}}, "geometry": {"coordinates": [1, 2, 300.5]},
         "parameters": {"T2M": {"units": "C"}, "PRECTOTCORR": {"units": "mm/day"}},
         "properties": {"parameter": {"T2M": {"202001": 20.0, "202002": -999.0, "202013": 21.0},
                                      "PRECTOTCORR": {"202001": 1.5, "202002": 2.0, "202013": 1.7}}}}
    return p | over


def test_power_drops_fill_values_and_the_annual_month_13():
    data, through, details = power.parse(payload())
    assert data == {"temp": {"2020-01": 20.0}, "rain": {"2020-01": 1.5, "2020-02": 2.0}}
    assert through == "2020-01" and details["cell_elevation_m"] == 300.5


def test_power_rejects_changed_units_and_error_pages():
    with pytest.raises(BadData):
        power.parse(payload(parameters={"T2M": {"units": "F"}, "PRECTOTCORR": {"units": "mm/day"}}))
    with pytest.raises(BadData):
        power.parse({"messages": ["down"]})


def test_power_falls_back_a_year_in_early_january(monkeypatch):
    from datetime import date
    asked = []

    class R:
        status_code = 422

        def json(self):
            return payload()

    def fake(url, params):
        asked.append(params["end"])
        if params["end"] >= 2026:
            raise requests.HTTPError(response=R())
        return R()

    monkeypatch.setattr(power.http, "get", fake)
    power.fetch("u", {"lat": 0, "lon": 0}, date(2027, 1, 3))
    assert asked == [2027, 2026, 2025]


def test_era5_leaves_out_months_with_missing_days():
    days = [f"2021-01-{d:02d}" for d in range(1, 32)] + [f"2021-02-{d:02d}" for d in range(1, 29)]
    temps = [10.0] * 31 + [None] + [12.0] * 27
    p = {"daily": {"time": days, "temperature_2m_mean": temps, "precipitation_sum": [2.0] * 59},
         "daily_units": {"temperature_2m_mean": "°C", "precipitation_sum": "mm"}}
    data, _ = era5.parse(p)
    assert data["temp"] == {"2021-01": 10.0}
    assert data["rain"] == {"2021-01": 2.0, "2021-02": 2.0}


def test_igcc_reports_a_changed_layout():
    with pytest.raises(BadData):
        igcc.parse({k: "a,b\n1,2\n" for k in igcc.FILES})


def test_power_leaves_out_one_absurd_month_but_refuses_many():
    p = payload()
    rain = {f"2019{m:02d}": 2.0 for m in range(1, 13)} | {"201907": 412.0}
    p["properties"]["parameter"]["PRECTOTCORR"] = rain
    assert "2019-07" not in power.parse(p)[0]["rain"] and len(power.parse(p)[0]["rain"]) == 11
    p["properties"]["parameter"]["PRECTOTCORR"] = {k: 412.0 for k in rain}
    with pytest.raises(BadData):
        power.parse(p)
