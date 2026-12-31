"""Paths and config files."""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTINENTS = {"Africa", "Asia", "Europe", "North America", "South America", "Oceania"}


@dataclass(frozen=True)
class Paths:
    raw: Path  # data as fetched, normalised. Not deployed.
    public: Path  # what the site reads


DEFAULT_PATHS = Paths(raw=ROOT / "data" / "raw", public=ROOT / "public" / "data")


def load_sources() -> dict:
    return json.loads((ROOT / "config" / "sources.json").read_text("utf-8"))


def load_cities(path: Path | None = None) -> list[dict]:
    cities = json.loads((path or ROOT / "config" / "cities.json").read_text("utf-8"))["cities"]
    problems = check_cities(cities)
    if problems:
        raise ValueError("config/cities.json has problems:\n- " + "\n- ".join(problems))
    return cities


def check_cities(cities: list[dict]) -> list[str]:
    """Return a readable list of mistakes; empty when the list is fine."""
    problems, seen = [], set()
    for i, c in enumerate(cities):
        label = c.get("id") or f"entry {i + 1}"
        missing = {"id", "name", "country", "continent", "lat", "lon"} - c.keys()
        if missing:
            problems.append(f"{label}: missing {', '.join(sorted(missing))}")
            continue
        if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", c["id"]):
            problems.append(f"{label}: id must be lowercase letters, digits and hyphens")
        if c["id"] in seen:
            problems.append(f"{label}: id is used twice")
        seen.add(c["id"])
        if not re.fullmatch(r"[A-Z]{2}", c.get("country_code", "XX")):
            problems.append(f"{label}: country_code must be two capital letters")
        if c["continent"] not in CONTINENTS:
            problems.append(f"{label}: continent must be one of {', '.join(sorted(CONTINENTS))}")
        for key, limit in (("lat", 90), ("lon", 180)):
            v = c[key]
            if isinstance(v, bool) or not isinstance(v, (int, float)) or abs(v) > limit:
                problems.append(f"{label}: {key} must be a number from -{limit} to {limit}")
    return problems
