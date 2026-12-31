"""Label each season El Niño, La Niña or neutral from RONI."""
from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal

THRESHOLD = Decimal("0.5")
MIN_RUN = 5


def _side(value: float) -> int:
    # NOAA judges values rounded to one decimal, so 0.45 counts as 0.5.
    v = Decimal(str(value)).quantize(Decimal("0.1"), ROUND_HALF_UP)
    return 1 if v >= THRESHOLD else -1 if v <= -THRESHOLD else 0


def classify(values: list[float]) -> list[str]:
    """Return 'el_nino', 'la_nina', 'neutral', 'brief' or 'developing' for each season.

    An event needs five or more overlapping seasons in a row past ±0.5 °C.
    Shorter runs are 'brief' and left out of comparisons: they are neither an
    event nor neutral. A short run still going at the end is 'developing'.
    """
    sides, out, i = [_side(v) for v in values], [], 0
    while i < len(sides):
        j = i
        while j < len(sides) and sides[j] == sides[i]:
            j += 1
        if sides[i] == 0:
            label = "neutral"
        elif j - i >= MIN_RUN:
            label = "el_nino" if sides[i] > 0 else "la_nina"
        else:
            label = "developing" if j == len(sides) else "brief"
        out += [label] * (j - i)
        i = j
    return out
