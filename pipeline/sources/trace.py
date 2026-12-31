"""Climate TRACE: estimated greenhouse gas emissions of each urban area, by industry."""
from __future__ import annotations

import io

from .. import http
from ..store import BadData

GAS = "co2e_100yr"


def find_areas(parquet: bytes, cities: list[dict]) -> dict[str, dict | None]:
    """The urban area each city centre falls inside."""
    import pyarrow.parquet as pq
    from shapely import Point, from_wkb

    f = pq.ParquetFile(io.BytesIO(parquet))
    need = {"geometry_ref", "name", "geometry"}
    if not need <= set(f.schema_arrow.names):
        raise BadData("Climate TRACE boundaries: unexpected columns")
    found: dict[str, dict | None] = {c["id"]: None for c in cities}
    for batch in f.iter_batches(columns=sorted(need), batch_size=500):
        shapes = from_wkb(batch.column("geometry").to_pylist())
        ids, names = batch.column("geometry_ref").to_pylist(), batch.column("name").to_pylist()
        for shape, ref, name in zip(shapes, ids, names):
            if shape is None:
                continue
            x0, y0, x1, y1 = shape.bounds
            for c in cities:
                if x0 <= c["lon"] <= x1 and y0 <= c["lat"] <= y1 and shape.contains(Point(c["lon"], c["lat"])):
                    found[c["id"]] = dict(id=ref, name=name)
    return found


def parse(payload: dict, area: str, year: int) -> dict:
    """Tonnes for a full year: total and by sector. Forests are left out, as they can be negative."""
    if (payload.get("location") or {}).get("cityId") != area:
        raise BadData("Climate TRACE: answer is for another place")

    def add(rows, by):
        seen, total = set(), {}
        for r in rows:
            if r.get("gas") != GAS or r.get("year") != year or r.get("emissionsQuantity") is None:
                continue
            k = r["sector"] if by else "total"
            if (k, r.get("month")) in seen or k == "forestry-and-land-use":
                continue
            seen.add((k, r.get("month")))
            total.setdefault(k, []).append((r.get("month"), float(r["emissionsQuantity"])))
        return total

    try:
        whole = add(payload["totals"]["timeseries"], False).get("total", [])
        parts = add(payload["sectors"]["timeseries"], True)
    except (KeyError, TypeError) as e:
        raise BadData(f"Climate TRACE: unexpected answer ({e})") from e
    if len(whole) not in (1, 12) or (len(whole) == 1 and whole[0][0] is not None):
        raise BadData(f"Climate TRACE: {year} has {len(whole)} of 12 months")
    total = sum(v for _, v in whole)
    sectors = {k: round(sum(v for _, v in rows)) for k, rows in parts.items()}
    if total <= 0 or abs(sum(sectors.values()) - total) > 0.05 * total:
        raise BadData("Climate TRACE: industries do not add up to the total")
    return dict(year=year, total=round(total), sectors=dict(sorted(sectors.items(), key=lambda kv: -kv[1])))


def fetch(base: str, area: str, today_year: int) -> dict:
    """The latest full year. Last year may still be incomplete, so fall back one."""
    problem = None
    for year in (today_year - 1, today_year - 2):
        try:
            return parse(http.get(f"{base}/sources/emissions", dict(cityId=area, year=year, gas=GAS, sectors="all_no_forest")).json(), area, year)
        except (BadData, http.requests.HTTPError) as e:
            problem = e
    raise problem
