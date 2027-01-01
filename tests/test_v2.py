import json
import io
from pathlib import Path
from datetime import date

import numpy as np
import pytest

from pipeline import refresh
from pipeline.analyse import broken_nasa_months, calibrate, city_trend, compare_seasons, station_links
from pipeline.config import Paths
from pipeline.seasons import SEASONS
from pipeline.sources import chirps, trace
from pipeline.store import BadData, read

CITY = dict(id="a", name="A", country="Y", continent="Asia", lat=10.02, lon=20.02)
SEA = dict(CITY, id="b", lat=10.02, lon=19.96)
FAR = dict(CITY, id="c", lat=64.1, lon=-21.9)


@pytest.fixture
def maps(tmp_path):
    """Two small maps, 0.05 degrees, with sea on the left and rain that names its month."""
    import rasterio
    from rasterio.transform import from_origin

    for month, value in (("1981-01", 31.0), ("1981-02", 56.0), ("2020-01", 62.0)):
        a = np.full((40, 40), value, "float32")
        a[:, :20] = -9999
        for part, path in enumerate(chirps.file_urls(f"{tmp_path}/", month), 1):
            Path(path).parent.mkdir(parents=True)
            with rasterio.open(path, "w", driver="GTiff", height=40, width=40, count=1, dtype="float32", crs="EPSG:4326",
                               transform=from_origin(19.0, 11.0, 0.05, 0.05), nodata=-9999) as ds:
                ds.write(np.where(a < 0, a, a * part / 6), 1)  # parts of 1/6, 2/6 and 3/6 add up to the month
    return f"{tmp_path}/"


def test_chirps_reads_pixels_moves_off_the_sea_and_resumes(maps, monkeypatch):
    monkeypatch.setattr(chirps, "months_until", lambda t: ["1981-03", "1981-02", "1981-01"])
    out, left, error = chirps.update(maps, [CITY, SEA, FAR], {}, date(2026, 1, 1), 5, prefix="")
    assert left == 0 and error is None
    assert out["data"]["a"] == {"1981-01": 1.0, "1981-02": 2.0}  # mm per day, and March is not out yet
    assert out["data"]["b"] == out["data"]["a"]  # nearest land pixel
    assert out["cells"]["c"] is None and chirps.series(out, FAR) is None
    assert chirps.series(out, CITY)["1981-02"] == 2.0
    assert chirps.series(out, dict(CITY, lat=11)) is None  # the city moved
    monkeypatch.setattr(chirps, "read_month", lambda *a: pytest.fail("read again") if a[2] != "1981-03" else {})
    chirps.update(maps, [CITY], out, date(2026, 1, 1), 5, prefix="")


def test_chirps_is_not_used_until_the_early_years_are_in():
    saved = dict(places={"a": [10.02, 20.02]}, data={"a": {"2020-01": 1.0}}, cells={})
    assert chirps.series(saved, CITY) is None


def test_chirps_uses_the_published_folder_layout():
    assert chirps.file_urls("b/", "2026-11")[2] == "b/2026/11/21/chirps-v3.0.2026.11.3.tif"


def test_chirps_leaves_out_a_month_with_a_missing_part(maps, monkeypatch):
    Path(chirps.file_urls(maps, "1981-01")[1]).unlink()
    monkeypatch.setattr(chirps, "months_until", lambda t: ["1981-04", "1981-03", "1981-02", "1981-01"])
    out, _, error = chirps.update(maps, [CITY], {}, date(2026, 1, 1), 5, prefix="")
    assert error is None and out["data"]["a"] == {"1981-02": 2.0}


def test_chirps_keeps_what_it_read_before_an_error(maps, monkeypatch):
    monkeypatch.setattr(chirps, "WORKERS", 1)
    monkeypatch.setattr(chirps, "months_until", lambda t: ["1981-04", "1981-03", "1981-02", "1981-01"])
    bad = chirps.file_urls(maps, "1981-01")[0]
    Path(bad).write_text("not a map")
    out, _, error = chirps.update(maps, [CITY], {}, date(2026, 1, 1), 5, prefix="")
    assert error and out["data"]["a"] == {"1981-02": 2.0}


def test_a_failed_first_read_keeps_the_saved_file(tmp_path, monkeypatch):
    monkeypatch.setattr(chirps, "update", lambda *a: (_ for _ in ()).throw(OSError("timed out")))
    paths, report = Paths(tmp_path / "raw", tmp_path / "pub"), refresh.Report(None)
    refresh.fetch_chirps({"url": "x"}, [CITY], paths, report, 5)
    assert report.sources["chirps"]["ok"] is False and not (paths.raw / "chirps.json").exists()


def payload(area="ghs-fua_1", months=range(1, 13), power=60.0):
    base = [dict(year=2025, month=m, gas="co2e_100yr") for m in months]
    return dict(location=dict(cityId=area), totals=dict(timeseries=[dict(b, emissionsQuantity=100.0) for b in base]),
                sectors=dict(timeseries=[dict(b, sector=s, emissionsQuantity=q) for b in base for s, q in (("power", power), ("mineral-extraction", 40.0))]))


def test_trace_adds_a_full_year_by_industry():
    out = trace.parse(payload(), "ghs-fua_1", 2025)
    assert out == dict(year=2025, total=1200, sectors={"power": 720, "mineral-extraction": 480})


@pytest.mark.parametrize("bad", [payload(area="ghs-fua_2"), payload(months=range(1, 9)), payload(power=10.0), {"location": {"cityId": "ghs-fua_1"}}])
def test_trace_refuses_wrong_places_part_years_and_sums_that_do_not_add_up(bad):
    with pytest.raises(BadData):
        trace.parse(bad, "ghs-fua_1", 2025)


def boundaries():
    import pyarrow as pa
    import pyarrow.parquet as pq
    from shapely import box, to_wkb

    t = pa.table(dict(geometry_ref=["ghs-fua_9", "ghs-fua_1"], name=["Elsewhere", "Town"], geometry=[to_wkb(box(0, 0, 1, 1)), to_wkb(box(19.9, 9.9, 20.1, 10.1))]))
    buf = io.BytesIO()
    pq.write_table(t, buf)
    return buf.getvalue()


def test_trace_finds_the_area_once_and_reports_cities_without_one(tmp_path, monkeypatch):
    asked = []

    class R:
        content = boundaries()

        def json(self):
            return payload()

    monkeypatch.setattr(refresh.http, "get", lambda url, *a, **k: (asked.append(url), R())[1])
    monkeypatch.setattr(trace.http, "get", refresh.http.get)
    paths, report, src = Paths(tmp_path / "raw", tmp_path / "pub"), refresh.Report(None), dict(url="api", areas_url="areas")
    monkeypatch.setattr(refresh, "date", type("D", (), {"today": staticmethod(lambda: date(2026, 6, 1))}))
    refresh.fetch_trace(src, [CITY, FAR], paths, report, pause=0)
    assert read(paths.raw / "trace" / "a.json")["data"]["area"] == dict(id="ghs-fua_1", name="Town")
    assert "no matching urban area" in report.sources["trace"]["error"]
    asked.clear()
    refresh.fetch_trace(src, [CITY], paths, report, pause=0)
    assert asked == ["api/sources/emissions"] and report.sources["trace"]["ok"]


MONTHS = [f"{y}-{m:02d}" for y in range(1981, 2026) for m in range(1, 13)]


def test_calibration_moves_the_level_but_not_the_trend():
    rng = np.random.default_rng(1)
    nasa = {m: 15 + 0.03 * (int(m[:4]) - 1981) + rng.normal() * 0.2 for m in MONTHS}
    station = dict(data={m: v - 4 for m, v in nasa.items()})
    out, how = calibrate(nasa, station, None)
    assert how["to"] == "station" and how["shift"] == pytest.approx(-4)
    assert city_trend(out, "temp")["slope"] == pytest.approx(city_trend(nasa, "temp")["slope"])
    assert calibrate(nasa, None, {m: v + 1 for m, v in nasa.items()})[1]["to"] == "era5"
    assert calibrate(nasa, None, None) == (nasa, None)


def test_a_third_dataset_can_only_weaken():
    rng = np.random.default_rng(2)
    roni = {s: {y: float(rng.normal()) for y in range(1981, 2026)} for s in SEASONS}
    phase = {s: {y: "neutral" for y in range(1981, 2026)} for s in SEASONS}
    make = lambda k: {m: max(0.0, 5 + k * roni["JJA"][int(m[:4])] + rng.normal(0, 0.3)) for m in MONTHS}
    a, b = make(1), make(1)
    get = lambda third: compare_seasons(a, "rain", phase, [], b, roni, third)[6]["link"]["status"]
    assert get(None) == "signal" and get(make(1)) == "signal" and get(make(0)) == "mixed"
    assert compare_seasons(make(0), "rain", phase, [], make(0), roni, make(1))[6]["link"]["status"] == "no_signal"
    assert station_links(dict(data=a), "rain", roni)[6]["status"] == "signal"


def test_broken_nasa_months_need_everyone_to_disagree():
    usual = {m: 2.0 for m in MONTHS}
    nasa = usual | {"2020-02": 25.0}
    assert broken_nasa_months(nasa, usual, usual) == ["2020-02"]
    assert broken_nasa_months(nasa, usual, usual | {"2020-02": 22.0}) == []  # a real flood
    wet = {m: 25.0 for m in MONTHS}
    assert broken_nasa_months(wet, usual, usual) == []  # NASA is always wetter here: a bias, not an error


def test_browser_fixture_matches_the_pipeline():
    from scripts.browser_fixture import PATH, build
    saved = json.loads(PATH.read_text("utf-8"))
    for k in ("full", "single"):
        fresh = json.loads(json.dumps(build()[k]))
        assert [r["link"]["status"] for r in fresh["rain"]["seasons"]] == [r["link"]["status"] for r in saved[k]["rain"]["seasons"]]
        assert fresh["temp"]["trend"]["slope"] == pytest.approx(saved[k]["temp"]["trend"]["slope"])
