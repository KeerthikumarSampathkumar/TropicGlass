import json

import pytest
import requests

from pipeline import refresh
from pipeline.config import Paths, load_cities, load_sources
from pipeline.demo import make
from pipeline.store import BadData, read, save_fetch

RONI = "SEAS YR ANOM\nDJF 1950 -1.19\nJFM 1950 -1.08\n"


class Answer:
    def __init__(self, text):
        self.text = text


def save(path, through="2020-01", data=1):
    return save_fetch(path, source="x", url="u", data_through=through, data=data)


def test_unchanged_data_is_not_rewritten_and_shorter_data_is_refused(tmp_path):
    p = tmp_path / "x.json"
    assert save(p) is True
    before = p.read_bytes()
    assert save(p) is False
    with pytest.raises(BadData):
        save(p, "2019-12", 2)
    assert p.read_bytes() == before
    assert save(p, "2020-02", 2) is True


@pytest.mark.parametrize("failure", ["offline", "html"])
def test_failed_fetch_keeps_the_last_good_file_and_says_so(tmp_path, monkeypatch, failure):
    paths = Paths(tmp_path / "raw", tmp_path / "public")
    monkeypatch.setattr(refresh, "DEFAULT_PATHS", paths)
    monkeypatch.setattr(refresh.http, "get", lambda *a, **k: Answer(RONI))
    refresh.main(["--only", "roni"])
    good = (paths.raw / "roni.json").read_bytes()

    def bad(*a, **k):
        if failure == "offline":
            raise requests.ConnectionError("no route")
        return Answer("<html>maintenance</html>")

    monkeypatch.setattr(refresh.http, "get", bad)
    refresh.main(["--only", "roni"])
    assert (paths.raw / "roni.json").read_bytes() == good
    s = read(paths.public / "status.json")["sources"]["roni"]
    assert s["ok"] is False and s["error"] and s["data_through"] == "1950-02" and s["fetched_at"]


def test_cities_without_data_are_listed_but_not_invented(tmp_path):
    paths = Paths(tmp_path / "raw", tmp_path / "public")
    refresh.build(load_cities(), paths, load_sources(), refresh.Report(None))
    assert not any(c["ready"] for c in read(paths.public / "cities.json")["cities"])
    assert not (paths.public / "cities").exists() and not (paths.public / "enso.json").exists()


def test_era5_stops_at_the_limit_and_resumes(tmp_path, monkeypatch):
    paths, cities = Paths(tmp_path / "raw", tmp_path / "public"), load_cities()[:5]
    for c in cities:
        save_fetch(paths.raw / "power" / f"{c['id']}.json", source="power", url="u", data_through="2025-12", data={}, lat=c["lat"], lon=c["lon"])
    asked = []
    monkeypatch.setattr(refresh.era5, "fetch", lambda url, c, end: (asked.append(c["id"]), ({}, f"{end}-12"))[1])
    for _ in range(3):
        refresh.fetch_era5({"url": "u"}, cities, paths, refresh.Report(None), limit=2, pause=0)
    assert asked == [c["id"] for c in cities]


def test_demo_files_are_all_marked(tmp_path):
    make(tmp_path)
    files = list((tmp_path / "data").rglob("*.json"))
    assert len(files) > 3 and all(json.loads(f.read_text())["demo"] for f in files)
