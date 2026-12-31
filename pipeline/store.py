"""Reading and writing JSON so that a failed fetch can never damage good data."""
from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path

SCHEMA_VERSION = 1


class BadData(Exception):
    """The source answered, but the answer is not something we can trust."""


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def read(path: Path) -> dict | None:
    return json.loads(path.read_text("utf-8")) if path.exists() else None


def write(path: Path, obj: dict) -> None:
    """Write to a temporary file, then swap it in, so readers never see half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(
        json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n", "utf-8"
    )
    os.replace(tmp, path)


def save_fetch(path: Path, *, source: str, url: str, data_through: str, data, **extra) -> bool:
    """Save fetched data. Returns False if it matches what we already have.

    Raises BadData, leaving the old file alone, if the new data ends earlier
    than the old: that usually means a truncated or broken download.
    """
    old = read(path)
    if old:
        if data_through < old["data_through"]:
            raise BadData(f"{source}: new data ends {data_through}, but we already have {old['data_through']}")
        if old["data"] == data and old["url"] == url:
            return False
    write(path, dict(schema_version=SCHEMA_VERSION, source=source, url=url, fetched_at=now(),
                     data_through=data_through, **extra, data=data))
    return True
