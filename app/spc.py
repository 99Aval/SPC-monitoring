"""Statistical process control calculations.

Pure functions over plain lists so they are easy to test without pandas.
Every chart returns JSON-ready points plus its centre line and limits.
"""

from __future__ import annotations

import math

# A2, D3, D4 for X-bar/R charts, indexed by subgroup size.
XBAR_R_CONSTANTS = {
    2: (1.880, 0.000, 3.267),
    3: (1.023, 0.000, 2.574),
    4: (0.729, 0.000, 2.282),
    5: (0.577, 0.000, 2.114),
    6: (0.483, 0.000, 2.004),
    7: (0.419, 0.076, 1.924),
    8: (0.373, 0.136, 1.864),
    9: (0.337, 0.184, 1.816),
    10: (0.308, 0.223, 1.777),
}
D2_FOR_MR = 1.128  # n = 2, used to estimate sigma from the moving range

# B3, B4 for S charts, indexed by subgroup size.
S_CHART_CONSTANTS = {
    2: (0.000, 3.267),
    3: (0.000, 2.568),
    4: (0.000, 2.266),
    5: (0.000, 2.089),
    6: (0.030, 1.970),
    7: (0.118, 1.882),
    8: (0.185, 1.815),
    9: (0.239, 1.761),
    10: (0.284, 1.716),
}


def _mean(values: list[float]) -> float:
    return sum(values) / len(values) if values else 0.0


def _std(values: list[float], ddof: int = 1) -> float:
    n = len(values)
    if n - ddof <= 0:
        return 0.0
    mu = _mean(values)
    return math.sqrt(sum((v - mu) ** 2 for v in values) / (n - ddof))


def _r(value: float, places: int = 4) -> float:
    return round(float(value), places)


AUTOCORR_LIMIT = 0.8  # above this, short-term sigma (MR, R) badly underestimates spread


def lag1_autocorr(values: list[float]) -> float:
    n = len(values)
    if n < 3:
        return 0.0
    mu = _mean(values)
    den = sum((v - mu) ** 2 for v in values)
    if den == 0:
        return 0.0
    return sum((values[i] - mu) * (values[i - 1] - mu) for i in range(1, n)) / den


AR_MIN_POINTS = 100  # below this a single step change dominates rho, so keep textbook limits
def persistent(rho: float, n: int) -> bool:
    return rho > AUTOCORR_LIMIT and n >= AR_MIN_POINTS
def mean_variance_factor(rho: float, n: int) -> float:
    """Var(mean of n consecutive AR(1) readings) / sigma^2. Equals 1/n for independent readings."""
    return (1 + 2 * sum((1 - k / n) * rho**k for k in range(1, n))) / n
def ewma_variance_factor(rho: float, lam: float) -> float:
    """Asymptotic EWMA variance inflation for an AR(1) process, relative to independent readings."""
    phi = (1 - lam) * rho
    return (1 + phi) / (1 - phi)
def long_run_sd_factor(rho: float) -> float:
    """Long-run standard deviation of AR(1) readings, relative to the marginal standard deviation."""
    return math.sqrt((1 + rho) / (1 - rho)) if rho < 1 else 1e6
def xbar_r(values: list[float], subgroup: int = 5) -> dict:
    """X-bar and R charts for consecutive rational subgroups."""
    if subgroup not in XBAR_R_CONSTANTS:
        raise ValueError(f"subgroup must be 2..10, got {subgroup}")

    groups = [values[i : i + subgroup] for i in range(0, len(values) - subgroup + 1, subgroup)]
    if not groups:
        raise ValueError("not enough values for one subgroup")

    means = [_mean(g) for g in groups]
    ranges = [max(g) - min(g) for g in groups]
    xbar_center = _mean(means)
    r_center = _mean(ranges)
    a2, d3, d4 = XBAR_R_CONSTANTS[subgroup]

    rho = lag1_autocorr(values)
    if rho > AUTOCORR_LIMIT:
        # Within-subgroup range is ~0 on smooth, autocorrelated data. Use overall sigma and the
        # variance of a mean of consecutive correlated readings, not sigma / sqrt(n).
        half = 3 * _std(values) * math.sqrt(mean_variance_factor(rho, subgroup) if persistent(rho, len(values)) else 1 / subgroup)
        sigma_method = "overall"
    else:
        half = a2 * r_center
        sigma_method = "range"
    xbar_ucl = xbar_center + half
    xbar_lcl = xbar_center - half
    r_ucl = d4 * r_center
    r_lcl = d3 * r_center

    xbar_points = [
        {"i": i + 1, "value": _r(m), "ooc": m > xbar_ucl or m < xbar_lcl}
        for i, m in enumerate(means)
    ]
    r_points = [
        {"i": i + 1, "value": _r(r), "ooc": r > r_ucl or r < r_lcl}
        for i, r in enumerate(ranges)
    ]

    return {
        "xbar": {
            "points": xbar_points,
            "center": _r(xbar_center),
            "ucl": _r(xbar_ucl),
            "lcl": _r(xbar_lcl),
            "subgroup": subgroup,
            "sigma_method": sigma_method,
            "autocorr": _r(rho),
        },
        "r": {
            "points": r_points,
            "center": _r(r_center),
            "ucl": _r(r_ucl),
            "lcl": _r(r_lcl),
            "subgroup": subgroup,
        },
    }


def s_chart(values: list[float], subgroup: int = 5) -> dict:
    """S chart: standard deviation inside consecutive subgroups."""
    if subgroup not in S_CHART_CONSTANTS:
        raise ValueError(f"subgroup must be 2..10, got {subgroup}")

    groups = [values[i : i + subgroup] for i in range(0, len(values) - subgroup + 1, subgroup)]
    if not groups:
        raise ValueError("not enough values for one subgroup")

    deviations = [_std(g) for g in groups]
    center = _mean(deviations)
    b3, b4 = S_CHART_CONSTANTS[subgroup]
    ucl, lcl = b4 * center, b3 * center
    points = [
        {"i": i + 1, "value": _r(s), "ooc": s > ucl or s < lcl}
        for i, s in enumerate(deviations)
    ]

    return {
        "points": points,
        "center": _r(center),
        "ucl": _r(ucl),
        "lcl": _r(lcl),
        "subgroup": subgroup,
    }


def individuals(values: list[float]) -> dict:
    """I-MR charts for individual measurements."""
    if len(values) < 2:
        raise ValueError("I-MR needs at least two values")

    moving_ranges = [abs(values[i] - values[i - 1]) for i in range(1, len(values))]
    mr_center = _mean(moving_ranges)
    rho = lag1_autocorr(values)
    if rho > AUTOCORR_LIMIT:
        # MR-based sigma collapses on smooth drifting signals; use overall sigma instead.
        sigma = _std(values)
        sigma_method = "overall"
    else:
        sigma = mr_center / D2_FOR_MR if mr_center else 0.0
        sigma_method = "moving_range"
    center = _mean(values)
    i_ucl, i_lcl = center + 3 * sigma, center - 3 * sigma
    mr_ucl = 3.267 * mr_center

    i_points = [
        {"i": i, "value": _r(v), "ooc": v > i_ucl or v < i_lcl}
        for i, v in enumerate(values)
    ]
    mr_points = [
        {"i": i + 1, "value": _r(v), "ooc": v > mr_ucl}
        for i, v in enumerate(moving_ranges)
    ]

    return {
        "individuals": {
            "points": i_points,
            "center": _r(center),
            "ucl": _r(i_ucl),
            "lcl": _r(i_lcl),
            "sigma_method": sigma_method,
            "autocorr": _r(rho),
        },
        "moving_range": {
            "points": mr_points,
            "center": _r(mr_center),
            "ucl": _r(mr_ucl),
            "lcl": 0.0,
        },
    }


def ewma(values: list[float], lam: float = 0.2, limit: float = 3.0) -> dict:
    """EWMA chart with time-varying control limits."""
    center = _mean(values)
    sigma = _std(values)
    rho = lag1_autocorr(values)
    # Independent-reading limits flag ordinary wander on persistent signals, so widen them by the AR(1) factor.
    inflation = ewma_variance_factor(rho, lam) if persistent(rho, len(values)) else 1.0
    points = []
    z = center
    for i, value in enumerate(values, start=1):
        z = lam * value + (1 - lam) * z
        spread = limit * sigma * math.sqrt(
            inflation * lam / (2 - lam) * (1 - (1 - lam) ** (2 * i))
        )
        points.append(
            {
                "i": i,
                "value": _r(z),
                "ucl": _r(center + spread),
                "lcl": _r(center - spread),
                "ooc": z > center + spread or z < center - spread,
            }
        )

    return {
        "points": points,
        "center": _r(center),
        "lambda": lam,
        "sigma": _r(sigma),
        "autocorr": _r(rho),
        "inflation": _r(inflation),
    }


def cusum(values: list[float], k: float = 0.5, h: float = 5.0) -> dict:
    """Two-sided tabular CUSUM on standardised values."""
    center = _mean(values)
    sigma = _std(values)
    if sigma == 0:
        sigma = 1.0

    rho = lag1_autocorr(values)
    # On persistent signals, standardise by the long-run spread so k and h keep their usual meaning.
    scale = long_run_sd_factor(rho) if persistent(rho, len(values)) else 1.0
    sigma *= scale
    plus = minus = 0.0
    points = []
    for i, value in enumerate(values, start=1):
        z = (value - center) / sigma
        plus = max(0.0, plus + z - k)
        minus = max(0.0, minus - z - k)
        points.append(
            {
                "i": i,
                "cplus": _r(plus),
                "cminus": _r(minus),
                "ooc": plus > h or minus > h,
            }
        )

    return {
        "points": points,
        "center": 0.0,
        "k": k,
        "h": h,
        "target": _r(center),
        "sigma": _r(sigma),
        "autocorr": _r(rho),
        "scale": _r(scale),
    }


def p_chart(flags: list[int], bin_size: int = 200, labels: list[str] | None = None) -> dict:
    """p-chart for the proportion of defective units per bin."""
    if not flags:
        raise ValueError("p-chart needs at least one observation")

    groups = [flags[i : i + bin_size] for i in range(0, len(flags), bin_size)]
    total = len(flags)
    pbar = sum(flags) / total
    points = []
    for i, group in enumerate(groups):
        n = len(group)
        p = sum(group) / n
        spread = 3 * math.sqrt(pbar * (1 - pbar) / n) if 0 < pbar < 1 else 0.0
        ucl, lcl = min(1.0, pbar + spread), max(0.0, pbar - spread)
        points.append(
            {
                "i": i + 1,
                "label": labels[i] if labels and i < len(labels) else f"Bin {i + 1}",
                "p": p,
                "n": n,
                "defects": sum(group),
                "center": pbar,
                "ucl": ucl,
                "lcl": lcl,
                "ooc": p > ucl or p < lcl,
            }
        )

    return {
        "points": points,
        "center": pbar,
        "bin_size": bin_size,
        "total_defects": int(sum(flags)),
        "total_units": total,
    }


def trend_forecast(values: list[float], horizon: int = 20) -> dict:
    """Least-squares trend on the window plus a short extrapolation.

    This is a naive projection for operator awareness, not a trained model.
    """
    n = len(values)
    if n < 3:
        raise ValueError("trend needs at least three values")

    xs = list(range(n))
    x_mean = _mean(xs)
    y_mean = _mean(values)
    sxx = sum((x - x_mean) ** 2 for x in xs)
    slope = sum((x - x_mean) * (y - y_mean) for x, y in zip(xs, values)) / sxx
    intercept = y_mean - slope * x_mean

    residuals = [y - (intercept + slope * x) for x, y in zip(xs, values)]
    resid_sd = _std(residuals) if n > 2 else 0.0
    band = 1.96 * resid_sd

    points = [
        {"i": i, "value": _r(v), "fit": _r(intercept + slope * i)}
        for i, v in enumerate(values)
    ]
    forecast = []
    for step in range(1, horizon + 1):
        x = n - 1 + step
        est = intercept + slope * x
        forecast.append(
            {
                "i": x,
                "value": _r(est),
                "ucl": _r(est + band),
                "lcl": _r(est - band),
            }
        )

    # Express the slope relative to the process mean so it reads as %/sample.
    slope_pct = (slope / abs(y_mean) * 100) if y_mean else 0.0
    return {
        "points": points,
        "forecast": forecast,
        "slope": _r(slope, 6),
        "slope_pct": _r(slope_pct, 4),
        "horizon": horizon,
        "last": _r(values[-1]),
    }
