"""Indicators of Global Climate Change: published figures, copied without recalculation."""
from __future__ import annotations

import csv
import io

from .. import http
from ..store import BadData

FILES = {
    "gmst": "global_mean_temperatures/annual_averages.csv",
    "human": "anthropogenic_warming/multi_method_timeseries.csv",
    "headline": "anthropogenic_warming/Assessment-Update-2025_GMST_headlines.csv",
    "species": "anthropogenic_warming_by_species/temperature_relative_to_1750.csv",
    "ghg": "greenhouse_gas_concentrations/ghg_concentrations.csv",
    "forcing": "effective_radiative_forcing/ERF_best.csv",
    "mhw": "marine_heatwave_days/MHW_days_per_year_combined.csv",
}


def _rows(text: str) -> list[dict]:
    return list(csv.DictReader(io.StringIO(text)))


def _series(rows: list[dict], column: str, start: int = 0) -> list[list[float]]:
    return [[int(float(r["timebound_lower"])), float(r[column])] for r in rows
            if r[column] and int(float(r["timebound_lower"])) >= start]


def parse(texts: dict[str, str]) -> tuple[dict, str]:
    try:
        t = {k: _rows(v) for k, v in texts.items()}
        annual = [r for r in t["headline"] if not r["notes"] and float(r["time"]) % 1 == 0.5]
        latest = max(annual, key=lambda r: float(r["time"]))
        parts = {
            p: {"low": float(latest[f"{p}_p05"]), "best": float(latest[f"{p}_p50"]), "high": float(latest[f"{p}_p95"])}
            for p in ("anthropogenic", "ghg", "other_human_forcing", "natural")
        }
        mhw = []
        for r in t["mhw"]:
            values = [float(r[c]) for c in ("OISST", "OSTIA", "CRW", "ERA5") if r[c]]
            if len(values) >= 3:  # years with one or two datasets are not comparable
                mhw.append([int(float(r["timebound_lower"])), float(r["mean"]), min(values), max(values)])
        data = {
            "observed": _series(t["gmst"], "GMST"),
            "human": _series(t["human"], "Multi-method mean"),
            "headline": {"year": int(float(latest["time"])), "baseline": "1850-1900", "parts": parts},
            "species": [
                {"name": r["Compound emitted"], "low": float(r["Total_p5"]), "best": float(r["Total_p50"]),
                 "high": float(r["Total_p95"])} for r in t["species"]
            ],
            "co2": _series(t["ghg"], "CO2", 1850),
            "volcanic_forcing": _series(t["forcing"], "volcanic", 1950),
            "marine_heatwave_days": mhw,
        }
    except (KeyError, ValueError) as e:
        raise BadData(f"IGCC: unexpected file layout ({e})") from e
    return data, str(data["headline"]["year"])


def fetch(base: str) -> tuple[dict, str]:
    return parse({k: http.get(base + f).text for k, f in FILES.items()})
