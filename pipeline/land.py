"""The world in 2-degree cells, and which of them hold land."""
from __future__ import annotations

import json

import numpy as np

from .config import ROOT

ROWS, COLS = 90, 180  # from 90N and 180W


def share() -> np.ndarray:
    """Part of each 1-degree cell that is land, 0 to 1. Row 0 is the northernmost."""
    rows = json.loads((ROOT / "config" / "land.json").read_text("utf-8"))["rows"]
    return np.array([[int(c) for c in r] for r in rows]) / 9


def cells() -> np.ndarray:
    """Numbers (row * 180 + column) of the 2-degree cells with land, from 60S to 76N."""
    any_land = share().reshape(ROWS, 2, COLS, 2).max(axis=(1, 3)) > 0
    any_land[:7] = any_land[75:] = False
    return np.flatnonzero(any_land)


def centres(ids: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    return 89 - 2.0 * (ids // COLS), -179 + 2.0 * (ids % COLS)


def to_cells(values: np.ndarray, lat: np.ndarray, lon: np.ndarray, ids: np.ndarray) -> np.ndarray:
    """Average the last two dimensions (lat, lon) of a grid into the 2-degree cells."""
    lat, lon = np.asarray(lat, float), (np.asarray(lon, float) + 180) % 360 - 180
    row = np.clip(((90 - lat) // 2).astype(int), 0, ROWS - 1)
    col = np.clip(((lon + 180) // 2).astype(int), 0, COLS - 1)
    flat = np.asarray(values, float).reshape(*values.shape[:-2], -1)
    where = (row[:, None] * COLS + col[None, :]).ravel()
    order = np.argsort(where, kind="stable")
    used, start = np.unique(where[order], return_index=True)
    weight = np.repeat(np.cos(np.radians(lat)), len(lon))[order]
    total = np.add.reduceat(flat[..., order] * weight, start, axis=-1) / np.add.reduceat(weight, start)
    out = np.full((*total.shape[:-1], ROWS * COLS), np.nan)
    out[..., used] = total
    return out[..., ids]
