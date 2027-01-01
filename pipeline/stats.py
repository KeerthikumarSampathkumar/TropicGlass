"""Small statistical tools. Each is explained in docs/METHODS.md."""
from __future__ import annotations

import numpy as np
from scipy import stats

PERMUTATIONS = 9999
SEED = 20260101  # fixed, so the same data always gives the same result


def difference(a, b) -> dict:
    """Mean of a minus mean of b, with a 95% range that allows unequal spread (Welch)."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    va, vb = a.var(ddof=1) / len(a), b.var(ddof=1) / len(b)
    diff, se = a.mean() - b.mean(), np.sqrt(va + vb)
    if se == 0:
        return dict(diff=float(diff), low=float(diff), high=float(diff))
    df = (va + vb) ** 2 / (va**2 / (len(a) - 1) + vb**2 / (len(b) - 1))
    half = stats.t.ppf(0.975, df) * se
    return dict(diff=float(diff), low=float(diff - half), high=float(diff + half))


def permutation_p(a, b, n: int = PERMUTATIONS) -> float:
    """Two-sided p: how often does shuffling the year labels give a gap this big?"""
    a, b = np.asarray(a, float), np.asarray(b, float)
    pool, rng = np.concatenate([a, b]), np.random.default_rng(SEED)
    pool = pool - pool.mean()
    shuffled = rng.permuted(np.broadcast_to(pool, (n, len(pool))), axis=1)
    sa = shuffled[:, : len(a)].sum(axis=1)
    gaps = np.abs(sa / len(a) + sa / len(b))  # pool sums to 0, so sum(b) = -sum(a)
    seen = abs(a.mean() - b.mean())
    return float((np.sum(gaps >= seen - 1e-12) + 1) / (n + 1))


def benjamini_hochberg(ps: list[float]) -> list[float]:
    """Adjusted p-values controlling the false discovery rate."""
    if not ps:
        return []
    p, m = np.asarray(ps, float), len(ps)
    order = np.argsort(p)
    scaled = p[order] * m / np.arange(1, m + 1)
    q = np.empty(m)
    q[order] = np.minimum(np.minimum.accumulate(scaled[::-1])[::-1], 1)
    return [float(x) for x in q]


def detrend(by_year: dict[int, float]) -> dict[int, float]:
    """Remove a straight line, keeping the overall mean."""
    if len(by_year) < 3:
        return dict(by_year)
    x, y = np.array(list(by_year), float), np.array(list(by_year.values()), float)
    slope = np.polyfit(x - x.mean(), y, 1)[0]
    return {k: float(v - slope * (k - x.mean())) for k, v in by_year.items()}


def trend(by_year: dict[int, float]) -> dict:
    """Theil-Sen slope per decade. The 95% range is widened when one year
    resembles the next (positive lag-1 autocorrelation)."""
    x, y = np.array(list(by_year), float), np.array(list(by_year.values()), float)
    fit = stats.theilslopes(y, x, 0.95)
    resid = y - (fit.slope * x + fit.intercept)
    resid = resid - resid.mean()
    denom = float((resid**2).sum())
    r1 = min(max(float((resid[1:] * resid[:-1]).sum()) / denom, 0.0), 0.95) if denom > 1e-12 else 0.0
    widen = np.sqrt((1 + r1) / (1 - r1))
    s = fit.slope
    return dict(slope=float(s * 10), low=float((s - (s - fit.low_slope) * widen) * 10),
                high=float((s + (fit.high_slope - s) * widen) * 10), intercept=float(fit.intercept),
                n=len(x), start=int(x.min()), end=int(x.max()))


def correlation(a, b) -> float:
    a, b = np.asarray(a, float), np.asarray(b, float)
    denom = np.sqrt((a @ a) * (b @ b))
    return float(a @ b / denom) if denom > 1e-12 else 0.0


def partial_rank_correlation(x, y, controls) -> dict:
    """Spearman correlation of x and y after removing the controls from both."""
    n, k = len(x), len(controls)
    x, y = np.round(x, 9), np.round(y, 9)  # tiny rounding errors must not break ties
    controls = [np.round(c, 9) for c in controls]
    design = np.column_stack([np.ones(n)] + [stats.rankdata(c) for c in controls])

    def leftover(v):
        r = stats.rankdata(v)
        return r - design @ np.linalg.lstsq(design, r, rcond=None)[0]

    a, b = leftover(x), leftover(y)
    denom = np.sqrt((a @ a) * (b @ b))
    r = float(np.clip(a @ b / denom, -0.999999, 0.999999)) if denom > 1e-9 else 0.0
    df = n - 2 - k
    p = float(2 * stats.t.sf(abs(r) * np.sqrt(df / (1 - r * r)), df))
    half = 1.96 / np.sqrt(n - k - 3)
    z = np.arctanh(r)
    return dict(r=r, low=float(np.tanh(z - half)), high=float(np.tanh(z + half)), p=p, n=n)
