import csv
import io

import numpy as np
import pytest

from pipeline import land
from pipeline.config import ROOT
from pipeline.sources import forest, water
from pipeline.store import BadData
from scripts import track_record as tr


def cell(lat, lon):
    return list(land.cells()).index(int((90 - lat) // 2) * 180 + int((lon + 180) // 2))


def test_cells_hold_towns_and_small_islands_but_not_open_sea():
    for lat, lon in ((10.66, 77.01), (1.35, 103.8), (-18.1, 178.4), (-36.8, 174.8), (64.1, -21.9)):
        cell(lat, lon)
    with pytest.raises(ValueError):
        cell(-10.5, -120.5)


@pytest.mark.parametrize("east", [0, 180])  # longitudes 0..360 or -180..180
def test_grids_land_in_the_right_cell_whatever_their_order(east):
    lat, lon = np.arange(-89.5, 90), np.arange(0.5, 360) - east
    west = ((lon + 180) % 360 - 180)[None, :] + 0 * lat[:, None]
    a, b = land.centres(land.cells())
    assert np.allclose(land.to_cells(west, lat, lon, land.cells()), b)
    assert np.allclose(land.to_cells(lat[:, None] + 0 * west, lat, lon, land.cells()), a, atol=0.05)


def table(**change):
    row = dict(loss_ha="5", fire_loss_ha="1", primary_forest_loss_ha="", **{}) | change
    codes = [c for c in __import__("json").loads((ROOT / "config" / "iso.json").read_text())][:160]
    out = io.StringIO()
    w = csv.DictWriter(out, ["iso3", "country", "year", *row])
    w.writeheader()
    for c in codes + ["Z01"]:
        for y in (2001, 2003):
            w.writerow(dict(iso3=c, country="x", year=y, **row))
    return out.getvalue()


def test_forest_keeps_gaps_and_refuses_odd_values():
    d, last = forest.parse(table())
    assert last == "2003" and len(d["countries"]) == 160
    assert d["countries"]["AF"] == dict(loss=[5, None, 5], fire=[1, None, 1], primary=[None] * 3)
    with pytest.raises(BadData):
        forest.parse(table(loss_ha="-4"))
    with pytest.raises(BadData):
        forest.parse("a,b\n1,2\n")


def grace(path, trend=-1.0, bad=False):
    """A file laid out like the real one: quarter-degree, 0 to 360 east, south first."""
    h5py = pytest.importorskip("h5py")
    lat, lon = np.arange(-89.875, 90, 0.25), np.arange(0.125, 360, 0.25)
    months = [m for m in range(2002 * 12 + 3, 2026 * 12 + 9) if not 2017 * 12 + 6 <= m < 2018 * 12 + 5]
    days = [(np.datetime64(f"{m // 12}-{m % 12 + 1:02d}-16") - np.datetime64("2002-01-01")).astype(int) for m in months]
    with h5py.File(path, "w") as f:
        f["lat"], f["lon"], f["time"] = lat, lon, np.array(days, float)
        f["time"].attrs["Units"] = "days since 2002-01-01T00:00:00Z"
        g = f.create_dataset("lwe_thickness", (len(months), 720, 1440), "f4", chunks=(1, 720, 1440), compression="gzip", compression_opts=1)
        india = (lat > 5)[:, None] & (lat < 35)[:, None] & (lon > 65)[None, :] & (lon < 95)[None, :]
        for i, m in enumerate(months):
            g[i] = np.where(india, trend * (m / 12 - 2002) + 10 * np.sin(m * np.pi / 6), 0) * (1e6 if bad else 1)


def test_water_finds_a_steady_loss_without_the_seasons_and_keeps_the_gap(tmp_path):
    grace(tmp_path / "g.nc")
    d, through = water.parse(tmp_path / "g.nc")
    assert through == "2026-09"
    row = dict(zip(d["years"], d["cm"][d["cells"].index(int((90 - 20) // 2) * 180 + int((77 + 180) // 2))]))
    assert row[2017] is None and row[2018] is None
    assert row[2016] - row[2006] == pytest.approx(-10, abs=0.4)
    assert row[2026] - row[2016] == pytest.approx(-10, abs=0.6)  # nine months of the last year
    assert set(d["cm"][d["cells"].index(int((90 - 51) // 2) * 180 + int((10 + 180) // 2))]) == {0.0, None}
    fiji = int((90 + 17) // 2) * 180 + int((178 + 180) // 2)
    assert fiji not in d["cells"]  # too little land to weigh


def test_water_refuses_implausible_values(tmp_path):
    grace(tmp_path / "g.nc", bad=True)
    with pytest.raises(BadData):
        water.parse(tmp_path / "g.nc")


def test_months_sit_in_the_right_days_of_a_run():
    assert tr.span(2000, 1, 2) == (slice(31, 60), 2000 * 12 + 1)  # February in a leap year
    assert tr.span(2016, 12, 6)[1] == 2017 * 12 + 4
    assert max(tr.span(y, m, 6)[0].stop for y in tr.YEARS for m in range(1, 13)) == tr.DAYS


def made(skill, cells=150, skew=False, seed=0):
    rng = np.random.default_rng(seed)
    shape = (24, 12, 5)
    truth = rng.normal(size=(*shape, cells))
    signal = skill * truth + np.sqrt(1 - skill**2) * rng.normal(size=truth.shape)
    runs = 0.7 * signal[:, :, :, None] + 0.7 * rng.normal(size=(*shape, 10, cells))
    f = (lambda x: np.exp(1.2 * x)) if skew else (lambda x: x)
    return f(runs), f(truth)


@pytest.mark.parametrize("v,skew", [("temp", False), ("rain", True)])
def test_useless_forecasts_are_not_praised(v, skew):
    r = tr.score(v, *made(0, skew=skew))["near"]
    assert (r["verdict"] == 2).mean() < 0.07 and (r["verdict"] == -1).mean() < 0.07
    assert abs((r["right"] - r["guess"]).mean()) < 2


@pytest.mark.parametrize("v,skew", [("temp", False), ("rain", True)])
def test_good_forecasts_are_recognised(v, skew):
    r = tr.score(v, *made(0.7, skew=skew))["far"]
    assert (r["verdict"] == 2).mean() > 0.95 and (r["right"] > r["guess"] + 8).all()


def test_past_runs_are_read_from_the_archive_layout(tmp_path):
    ic, xr = pytest.importorskip("icechunk"), pytest.importorskip("xarray")
    lat, lon = np.arange(85, -90, -10.0), np.arange(-175, 180, 10.0)
    lead = np.arange(1, 216)
    start = np.array([f"1993-{m:02d}-01" for m in range(1, 13)], "datetime64[ns]")
    x = np.broadcast_to(lead[None, None, :, None, None] + 1000 * np.arange(12)[None, :, None, None, None], (12, 12, 215, 18, 36)).astype("f4")
    store = ic.local_filesystem_storage(str(tmp_path / "h"))
    session = ic.Repository.create(store).writable_session("main")
    dims = ("number", "init_time", "lead", "lat", "lon")
    xr.Dataset({v: (dims, x) for v in ("t2m", "pr")}, dict(number=np.arange(12), init_time=start, lead=lead.astype("timedelta64[D]").astype("timedelta64[ns]"), lat=lat, lon=lon)) \
        .to_zarr(session.store, group="single/1platx1plon", consolidated=False, encoding={v: dict(chunks=(10, 1, 46, 18, 36)) for v in ("t2m", "pr")})
    session.commit("x")
    got = tr.forecasts(1993, store)
    assert got.shape == (2, 12, 5, 10, len(land.cells()))
    one = got[..., ~np.isnan(got[0, 0, 0, 0])]
    assert np.allclose(one[0, 2, 0], 2000 + np.arange(32, 62).mean())  # April, in the run from 1 March


def test_observed_months_line_up(tmp_path):
    ic, xr = pytest.importorskip("icechunk"), pytest.importorskip("xarray")
    lat, lon = np.arange(90, -91, -1.0), np.arange(-179, 181, 1.0)
    time = np.arange("1990-01", "2018-01", dtype="datetime64[M]")
    x = np.broadcast_to(np.arange(len(time))[:, None, None] - 36.0, (len(time), 181, 360)).astype("f4")
    store = ic.local_filesystem_storage(str(tmp_path / "o"))
    session = ic.Repository.create(store).writable_session("main")
    xr.Dataset({v: (("time", "lat", "lon"), x) for v in ("t2m", "pr")}, dict(time=time.astype("datetime64[ns]"), lat=lat, lon=lon)) \
        .to_zarr(session.store, group="single/0p25latx0p25lon", consolidated=False)
    session.commit("x")
    got = tr.observed(store)
    assert got.shape[1] == 24 * 12 + 5 and np.allclose(got[0, :, 0], np.arange(got.shape[1]))
    assert np.allclose(tr.line_up(got[0])[1, 2, 0, 0], 12 + 3)  # April 1994


def test_world_records_are_picked_and_checked():
    from pipeline.sources import planet
    ice = "year,hemisphere,min_extent_mkm2,min_date\n" + "".join(f"{y},north,{6 - 0.02 * (y - 1979)},{y}-09-12\n{y},south,2,{y}-02-20\n" for y in range(1979, 2027)) + "2027,north,13.9,2027-01-08\n"
    d, last = planet.sea_ice(ice)
    assert last == "2026" and len(d) == 48  # a year whose September has not come yet is left out
    with pytest.raises(BadData):
        planet.sea_ice(ice.replace("5.0,2029", "x").replace("north,6.0", "north,60"))
    sheets = "date,greenland_gt,antarctica_gt\n" + "".join(f"{y}-{m:02d}-15,{-200 * (y - 2003)},{-100 * (y - 2003)}\n" for y in range(2002, 2027) for m in range(1, 13) if (y, m) >= (2002, 6) and not (y == 2017 and m > 5))
    d, _ = planet.ice_sheets(sheets)
    assert d[0] == [2003, 0] and d[-1] == [2026, -6900] and 2017 not in dict(d)
    with pytest.raises(BadData):
        planet.hunger("area,year\nWorld,2000\n")


def test_red_list_share_leaves_out_the_little_known():
    from pipeline.sources import planet
    rows = ["class_name,category,infra_rank"]
    for c in ("AMPHIBIA", "MAMMALIA", "AVES", "REPTILIA", "CHONDRICHTHYES", "PINOPSIDA"):
        rows += [f"{c},CR,"] * 40 + [f"{c},LC,"] * 60 + [f"{c},DD,"] * 50 + [f"{c},EX,"] * 10 + [f"{c},CR,subsp."] * 99
    rows += ["INSECTA,EN,"] * 45_000 + ["INSECTA,LC,"] * 110_000
    d, _ = planet.red_list("\n".join(rows))
    assert all(g == dict(judged=100, percent=40) for g in d["groups"].values()) and d["assessed"] == 155_960
