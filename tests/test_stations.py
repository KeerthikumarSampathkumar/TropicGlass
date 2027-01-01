"""Hand-made samples in NOAA's documented layouts."""
import io
import tarfile

import numpy as np
import pytest

from pipeline import refresh
from pipeline.analyse import city_trend, compare_station, impossible_months, screen_station
from pipeline.config import Paths, load_sources
from pipeline.sources import ghcn
from pipeline.store import BadData, read

CITY = dict(id="x", name="X", country="Y", continent="Asia", lat=10.0, lon=20.0)


def inv(name_col, stations):
    lines = []
    for i, (sid, lat, lon, elev, name) in enumerate(stations + [(f"ZZ{i:09d}", -60, 0, 1, "FAR") for i in range(1000)]):
        head = f"{sid:<11} {lat:8.4f} {lon:9.4f} {elev:6.1f}"
        lines.append(head.ljust(name_col) + name)
    return "\n".join(lines) + "\n"


def rain_line(ym, value, m=" ", q=" "):
    return f"XX000000001,{'A, NAME':<40},{10.0:9.4f},{20.0:10.4f},{5.0:8.2f},{ym},{value:6d},{m},{q},M,     0"


def temp_line(sid, year, values, qc=" "):
    return f"{sid:<11}{year}TAVG" + "".join(f"{v:5d} {qc} " for v in values)


def test_distance():
    assert ghcn.km(51.51, -0.13, 48.86, 2.35) == pytest.approx(343, abs=3)
    assert ghcn.km(0, 179.9, 0, -179.9) == pytest.approx(22, abs=1)  # across the date line


def test_inventory_reads_names_and_missing_elevation():
    s = ghcn.parse_inventory(inv(41, [("XX000000001", 10, 20, -999.0, "AIR PORT")]), (41, 79))
    assert s[0] == dict(id="XX000000001", lat=10, lon=20, elevation_m=None, name="AIR PORT")
    with pytest.raises(BadData):
        ghcn.parse_inventory("<html>", (41, 79))


def test_rain_units_traces_and_flags():
    text = "\n".join([rain_line("202001", 310), rain_line("202002", -1), rain_line("202003", 99, q="O"),
                      rain_line("202004", 300, m="A"), rain_line("202005", 300, m="C"), rain_line("197901", 300), "<html>"])
    assert ghcn.parse_rain(text) == {"2020-01": 1.0, "2020-02": 0.0, "2020-04": 1.0}


def test_temp_line_skips_missing_and_removed():
    v = ghcn.parse_temp_line(temp_line("XX000000001", 2020, [2150, -9999] + [-50] * 10))
    assert v["2020-01"] == 21.5 and "2020-02" not in v and v["2020-12"] == -0.5
    assert ghcn.parse_temp_line(temp_line("XX000000001", 2020, [2150] * 12, qc="X")) == {}


def archive(years=range(1981, 2026)):
    dat = "\n".join(temp_line(s, y, [2000 + m for m in range(12)]) for s in ("XX000000001",) for y in years) + "\n"
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as t:
        for name, text in (("v4/ghcnm.dat", dat), ("v4/ghcnm.inv", inv(38, [("XX000000001", 10.1, 20, 5, "A")]))):
            info = tarfile.TarInfo(name)
            info.size = len(text)
            t.addfile(info, io.BytesIO(text.encode()))
    return buf.getvalue()


def test_fetch_takes_the_nearest_station_with_enough_data(tmp_path, monkeypatch):
    full = "\n".join(rain_line(f"{y}{m:02d}", 100) for y in range(1981, 2026) for m in range(1, 13))
    stations = [("XX000000001", 10.2, 20, 5, "FULL"), ("XX000000002", 10.01, 20, 5, "SHORT"), ("XX000000003", 12, 20, 5, "TOO FAR")]
    asked = []

    class R:
        def __init__(self, text="", content=b""):
            self.text, self.content = text, content

    def fake(url, **k):
        if url.endswith("tar.gz"):
            return R(content=archive())
        if url.endswith("inventory.txt"):
            return R(inv(41, stations))
        asked.append(url[-6:-4])
        return R(full if url.endswith("1.csv") else rain_line("202001", 1))

    monkeypatch.setattr(ghcn.http, "get", fake)
    paths = Paths(tmp_path / "raw", tmp_path / "pub")
    report = refresh.Report(None)
    refresh.fetch_ghcn(load_sources()["ghcn"], [CITY], paths, report)
    d = read(paths.raw / "ghcn" / "x.json")["data"]
    assert asked == ["02", "01"]  # nearest first, and the far one is never asked for
    assert d["rain"]["name"] == "FULL" and d["temp"]["km"] < 12
    assert report.sources["ghcn"]["ok"]


def test_comparison_reports_match_and_bias():
    rng = np.random.default_rng(1)
    truth = {f"{y}-{m:02d}": 3 + rng.normal() * 0.5 for y in range(1981, 2026) for m in range(1, 13)}
    s = dict(id="1", name="N", km=5.0, elevation_m=1.0, data=truth)
    good = compare_station(s, {k: v * 1.2 for k, v in truth.items()}, "rain")
    assert good["match"] == "close" and good["bias"] == pytest.approx(20) and good["trend"]["station"]["n"] == 45
    bad = compare_station(s, {k: 3 + rng.normal() * 0.5 for k in truth}, "rain")
    assert bad["match"] == "poor"
    assert compare_station(None, truth, "rain") is None


def test_the_seasonal_cycle_alone_does_not_count_as_a_match():
    rng = np.random.default_rng(2)
    make = lambda: {f"{y}-{m:02d}": 10 * np.sin(m) + rng.normal() for y in range(1981, 2026) for m in range(1, 13)}
    assert compare_station(dict(id="1", name="N", km=5, elevation_m=1, data=make()), make(), "temp")["match"] == "poor"


def test_the_first_workflow_file_also_fetches_new_sources(monkeypatch, tmp_path):
    called = []
    monkeypatch.setattr(refresh, "DEFAULT_PATHS", Paths(tmp_path / "raw", tmp_path / "pub"))
    monkeypatch.setattr(refresh, "fetch_single", lambda k, *a: called.append(k))
    for k in ("power", "era5", "ghcn", "chirps", "trace"):
        monkeypatch.setattr(refresh, f"fetch_{k}", lambda *a, k=k, **kw: called.append(k))
    refresh.main(["--only", "roni,oni,dmi,nao,sam,igcc,power,era5"])
    assert {"ghcn", "chirps", "trace"} <= set(called)


MONTHS = [f"{y}-{m:02d}" for y in range(1981, 2026) for m in range(1, 13)]


def test_impossible_months_need_both_models_to_disagree():
    low, high = {m: 2.0 for m in MONTHS}, {m: 12.0 for m in MONTHS}
    rain = {m: 2.0 for m in MONTHS} | {"2000-04": 40.0}
    assert impossible_months(rain, low, low) == ["2000-04"]
    assert impossible_months(rain, low, high) == []  # one model saw a flood too
    s = screen_station(dict(id="1", data=rain), low, low)
    assert s["removed"] == 1 and "2000-04" not in s["data"]


def test_a_station_with_many_impossible_months_is_not_used():
    low = {m: 2.0 for m in MONTHS}
    rain = low | {f"20{y}-04": 40.0 for y in range(10, 20)}
    assert screen_station(dict(id="1", data=rain), low, low) is None
    assert screen_station(dict(id="1", data=rain), low, None) is not None  # cannot judge yet
    tried = [dict(id="bad", data=rain), dict(id="next", data=low)]
    assert ghcn.choose(tried, lambda s: screen_station(s, low, low) is not None)["id"] == "next"


def test_desert_stations_get_millimetres_not_percent():
    dry = {m: 0.01 + 0.001 * i % 0.01 for i, m in enumerate(MONTHS)}
    c = compare_station(dict(id="1", name="N", km=5, elevation_m=1, data=dry), {m: 0.1 for m in MONTHS}, "rain")
    assert c["bias_unit"] == "mm" and 20 < c["bias"] < 40


def test_a_station_can_only_weaken_a_trend():
    rng = np.random.default_rng(3)
    make = lambda slope: {m: 4 + slope * (int(m[:4]) - 1981) + rng.normal(0, 0.1) for m in MONTHS}
    nasa = make(0.05)
    st = lambda slope, v="rain": compare_station(dict(id="1", name="N", km=5, elevation_m=1, data=make(slope)), nasa, v)
    assert city_trend(nasa, "rain", make(0.05), st(0.05))["status"] == "signal"
    assert city_trend(nasa, "rain", make(0.05), st(0.005))["status"] == "mixed"
    assert city_trend(nasa, "temp", make(0.05), st(0.15, "temp"))["status"] == "signal"  # city heat is expected
    assert city_trend(make(0), "rain", make(0), st(0.05))["status"] == "no_signal"
