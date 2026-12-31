"""One polite HTTP helper for every source."""
from __future__ import annotations

import time

import requests

USER_AGENT = "global-climate-shift-dashboard/1.0 (open-source; monthly refresh)"
RETRY = {500, 502, 503, 504}


def get(url: str, params: dict | None = None, *, tries: int = 3, timeout: int = 90) -> requests.Response:
    """GET with retries for server errors. A 4xx (including 429) is raised at once."""
    for attempt in range(1, tries + 1):
        try:
            r = requests.get(url, params=params, timeout=timeout, headers={"User-Agent": USER_AGENT})
            if r.status_code not in RETRY or attempt == tries:
                r.raise_for_status()
                return r
        except (requests.ConnectionError, requests.Timeout):
            if attempt == tries:
                raise
        time.sleep(5 * attempt)
    raise AssertionError("unreachable")
