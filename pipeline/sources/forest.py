"""Tree cover loss by country and year, from Global Forest Watch."""
from __future__ import annotations

import csv
import io
import json

from .. import http
from ..config import ROOT
from ..store import BadData

COLUMNS = dict(loss="loss_ha", fire="fire_loss_ha", primary="primary_forest_loss_ha")
START = 2001


def parse(text: str) -> tuple[dict, str]:
    """{start, countries: {ISO2: {loss, fire, primary: [hectares per year]}}}"""
    rows = list(csv.DictReader(io.StringIO(text)))
    if not rows or not {"iso3", "year", *COLUMNS.values()} <= rows[0].keys():
        raise BadData("tree cover loss: unexpected columns")
    codes = json.loads((ROOT / "config" / "iso.json").read_text("utf-8"))
    last = max(int(r["year"]) for r in rows)
    out: dict[str, dict] = {}
    for r in rows:
        code = codes.get(r["iso3"])
        if not code:
            continue
        mine = out.setdefault(code, {k: [None] * (last - START + 1) for k in COLUMNS})
        for k, c in COLUMNS.items():
            v = float(r[c]) if r[c] else None
            if v is not None and not 0 <= v < 5e7:
                raise BadData(f"tree cover loss: implausible value for {r['iso3']} {r['year']}")
            mine[k][int(r["year"]) - START] = v if v is None else round(v)
    if len(out) < 150:
        raise BadData(f"tree cover loss: only {len(out)} countries")
    return dict(start=START, countries=dict(sorted(out.items()))), str(last)


def fetch(url: str) -> tuple[dict, str]:
    return parse(http.get(url).text)
