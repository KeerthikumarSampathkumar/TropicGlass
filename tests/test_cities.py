from pipeline.config import CONTINENTS, check_cities, load_cities

GOOD = dict(id="x-1", name="X", country="Y", continent="Asia", lat=1.0, lon=2.0)


def test_shipped_list_is_valid_and_covers_every_inhabited_continent():
    cities = load_cities()
    assert len(cities) >= 50
    assert {c["continent"] for c in cities} == CONTINENTS


def test_mistakes_are_reported():
    assert check_cities([GOOD]) == []
    assert "used twice" in check_cities([GOOD, GOOD])[0]
    assert "lat" in check_cities([{**GOOD, "lat": 95}])[0]
    assert "continent" in check_cities([{**GOOD, "continent": "Atlantis"}])[0]
    assert "id must" in check_cities([{**GOOD, "id": "Bad Id"}])[0]
    assert "missing" in check_cities([{"id": "x"}])[0]
