"""Anomaly episodes derived from control-chart signals.

Pure functions: no I/O. An episode is a run of consecutive out-of-control points on one chart.
Positions are 0-based indices into the analysed window. The caller maps them to record ids and times.
"""
from __future__ import annotations

CHART_ORDER = ("individuals", "moving_range", "xbar", "r", "s", "ewma", "cusum", "pchart")
# Same ordering the alert list uses: drift detectors are high, shift and proportion charts medium.
SEVERITY = {
    "ewma": "high", "cusum": "high",
    "individuals": "medium", "xbar": "medium", "pchart": "medium",
    "moving_range": "low", "r": "low", "s": "low",
}
TITLES = {
    "individuals": "Individuals outside limits",
    "moving_range": "Moving-range spike",
    "xbar": "Subgroup mean outside limits",
    "r": "Subgroup range outside limits",
    "s": "Subgroup sigma outside limits",
    "ewma": "EWMA out of control",
    "cusum": "CUSUM drift signal",
    "pchart": "{outcome} proportion out of control",
}


def _rows(kind: str, charts: dict) -> list[tuple[bool, float, float, float]]:
    """(out of control, plotted value, upper limit, lower limit) for each plotted point."""
    chart = charts[kind]
    if kind == "ewma" or kind == "pchart":
        return [(p["ooc"], p["value"] if kind == "ewma" else p["p"], p["ucl"], p["lcl"]) for p in chart["points"]]
    if kind == "cusum":
        h = chart["h"]
        return [(p["ooc"], p["cplus"] if p["cplus"] > h else -p["cminus"], h, -h) for p in chart["points"]]
    return [(p["ooc"], p["value"], chart["ucl"], chart["lcl"]) for p in chart["points"]]


def _center(kind: str, charts: dict) -> float:
    return 0.0 if kind == "cusum" else charts[kind]["center"]


def _records(kind: str, k: int, n: int, subgroup: int, bin_size: int) -> tuple[int, int]:
    """First and last record position behind plotted point k."""
    if kind in ("xbar", "r", "s"):
        return k * subgroup, k * subgroup + subgroup - 1
    if kind == "pchart":
        return k * bin_size, min(k * bin_size + bin_size, n) - 1
    if kind == "moving_range":
        return k + 1, k + 1  # the jump arrives with the later record
    return k, k


def detect(charts: dict, n: int, subgroup: int, bin_size: int) -> list[dict]:
    """Group consecutive out-of-control points of each chart into episodes."""
    found = []
    for kind in CHART_ORDER:
        rows = _rows(kind, charts)
        center = _center(kind, charts)
        run: list[int] = []
        for k in range(len(rows) + 1):
            if k < len(rows) and rows[k][0]:
                run.append(k)
                continue
            if run:
                found.append(_episode(kind, rows, center, run, len(rows), n, subgroup, bin_size))
                run = []
    return found


def _episode(kind, rows, center, run, plotted, n, subgroup, bin_size) -> dict:
    def excess(k):
        _, value, upper, lower = rows[k]
        return max(value - upper, lower - value)

    peak = max(run, key=excess)
    _, value, upper, lower = rows[peak]
    above = value - upper >= lower - value
    first = _records(kind, run[0], n, subgroup, bin_size)[0]
    last = _records(kind, run[-1], n, subgroup, bin_size)[1]
    return {
        "chart": kind,
        "first": first,
        "last": last,
        "points": len(run),
        "active": run[-1] == plotted - 1,
        "extreme": {
            "value": value,
            "limit": upper if above else lower,
            "side": "above" if above else "below",
            "center": center,
            "excess": excess(peak),
        },
    }


def describe(chart: str, points: int, extreme: dict, unit: str = "") -> str:
    """Plain-language summary of an episode, rebuilt whenever an episode grows."""
    suffix = f" {unit}" if unit and unit != "a.u." else ""
    if chart == "pchart":
        def show(v): return f"{v * 100:.4g}%"
    elif chart == "cusum":
        def show(v): return f"{v:.4g} (standardised)"
    else:
        def show(v): return f"{v:.5g}{suffix}"
    limit = "UCL" if extreme["side"] == "above" else "LCL"
    noun = "point" if points == 1 else "points"
    return (
        f"{points} {noun} {extreme['side']} the {limit}. "
        f"Peak {show(extreme['value'])} against a limit of {show(extreme['limit'])}."
    )

def title(chart: str, outcome: str) -> str:
    return TITLES[chart].format(outcome=outcome.capitalize())
