from uuid import uuid4

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import datasets, simulation
from app.main import app


@pytest.mark.parametrize("line", ["cell-line", "roll-to-roll"])
@pytest.mark.parametrize("mode", ["stored", "live"])
@pytest.mark.parametrize("subgroup", [2, 5, 10])
def test_dashboard_numeric_contract(line, mode, subgroup):
    client = TestClient(app)
    cfg = datasets.DATASETS[line]
    token = uuid4()
    args = {"window": 601, "subgroup": subgroup}
    path = f"/api/datasets/{line}"
    if mode == "live":
        stream = simulation.session(token, line, None)
        data = client.post(path + "/live", params={**args, "session": token.hex, "inject": True}).json()
        frame = stream.frame.tail(data["summary"]["rows"])
    else:
        data = client.get(path + "/analyze", params=args).json()
        frame = datasets.filter_frame(line, None, 601)
    x = frame[cfg["default_param"]].to_numpy()
    y = (frame[cfg["outcome"]["column"]].to_numpy() > 0).astype(int)
    n = len(x)
    c, summary = data["charts"], data["summary"]

    def same(actual, expected):
        np.testing.assert_allclose(actual, expected, atol=0.000051, rtol=0)

    def values(key, field="value"):
        return [point[field] for point in c[key]["points"]]

    def check_limits(key, expected, center, lo, hi):
        same(values(key), expected)
        same([c[key]["center"], c[key]["lcl"], c[key]["ucl"]], [center, lo, hi])
        assert values(key, "ooc") == list((expected < lo) | (expected > hi))

    assert summary["rows"] == n
    assert summary["defects"] == y.sum()
    assert summary["defect_rate"] == y.mean()
    same([summary["param"][k] for k in ("latest", "mean", "std", "min", "max")],
         [x[-1], x.mean(), x.std(ddof=1), x.min(), x.max()])
    m = x.mean()
    s = x.std(ddof=1)
    z = x - m
    rho = np.dot(z[1:], z[:-1]) / np.dot(z, z)
    mr = abs(np.diff(x))
    sigma = s if rho > 0.8 else mr.mean() / 1.128
    check_limits("individuals", x, m, m - 3*sigma, m + 3*sigma)
    check_limits("moving_range", mr, mr.mean(), 0, 3.267*mr.mean())
    groups = x[:n//subgroup*subgroup].reshape(-1, subgroup)
    means, ranges, stds = groups.mean(1), np.ptp(groups, axis=1), groups.std(1, ddof=1)
    a, d3, d4, b3, b4 = {2: (1.880, 0, 3.267, 0, 3.267), 5: (.577, 0, 2.114, 0, 2.089),
                          10: (.308, .223, 1.777, .284, 1.716)}[subgroup]
    corr = 1 + 2*sum((1-j/subgroup)*rho**j for j in range(1, subgroup))
    half = 3*s*np.sqrt(corr/subgroup) if rho > .8 and n >= 100 else 3*s/np.sqrt(subgroup) if rho > .8 else a*ranges.mean()
    check_limits("xbar", means, means.mean(), means.mean()-half, means.mean()+half)
    check_limits("r", ranges, ranges.mean(), d3*ranges.mean(), d4*ranges.mean())
    check_limits("s", stds, stds.mean(), b3*stds.mean(), b4*stds.mean())

    k = np.arange(1, n+1)
    inflation = (1+.8*rho)/(1-.8*rho) if rho > .8 and n >= 100 else 1
    half = s*np.sqrt(inflation*(1-.8**(2*k)))
    cs = s*np.sqrt((1+rho)/(1-rho)) if rho > .8 and n >= 100 else s
    ewma, plus, minus = [], [], []
    e, cp, cm = m, 0, 0
    for v in x:
        e = .2*v + .8*e
        cp = max(0, cp+(v-m)/cs-.5)
        cm = max(0, cm-(v-m)/cs-.5)
        ewma.append(e)
        plus.append(cp)
        minus.append(cm)
    for field, expected in (("value", ewma), ("lcl", m-half), ("ucl", m+half)):
        same(values("ewma", field), expected)
    assert values("ewma", "ooc") == list(abs(np.array(ewma)-m) > half)
    same(values("cusum", "cplus"), plus)
    same(values("cusum", "cminus"), minus)
    assert values("cusum", "ooc") == list(np.maximum(plus, minus) > 5)
    width = data["filter"]["bin_size"]
    assert c["pchart"]["center"] == y.mean()
    for j, point in enumerate(c["pchart"]["points"]):
        flags = y[j*width:(j+1)*width]
        band = 3*np.sqrt(y.mean()*(1-y.mean())/len(flags))
        lo, hi = max(0, y.mean()-band), min(1, y.mean()+band)
        assert point["n"] == len(flags) and point["defects"] == flags.sum()
        same([point["p"], point["lcl"], point["ucl"]], [flags.mean(), lo, hi])
        assert point["ooc"] == (flags.mean() < lo or flags.mean() > hi)
    a, b = np.polyfit(np.arange(n), x, 1)
    same(values("trend", "fit"), b+a*np.arange(n))
    same(values("trend"), x)
    same(c["trend"]["slope_pct"], 100*a/abs(m))
    forecasts = c["trend"]["forecast"]
    assert [p["i"] for p in forecasts] == list(range(n, n+20))
    assert all(p["lcl"] <= p["value"] <= p["ucl"] for p in forecasts)

    flags = [p["ooc"] for key in c if key != "trend" for p in c[key]["points"]]
    q = sum(flags)/len(flags)
    assert summary["control_share"] == 1-q
    score = round(np.clip(100*(1-.8*y.mean())*(1-.5*q)
                          -10*values("ewma", "ooc")[-1]-10*values("cusum", "ooc")[-1], 0, 100), 1)
    assert summary["health"] == score
    assert summary["health_label"] == next(label for cutoff, label in
        [(85, "Excellent"), (70, "Stable"), (50, "Watch"), (0, "Critical")] if score >= cutoff)
    p = data["prediction"]
    assert p["risk_pct"] == round(100*p["risk"], 1)
    if mode == "live":
        assert p["forced_records"] == 5
        assert p["risk"] == (5+25*p["base_rate"])/30
    else:
        assert p["metrics"]["train"] + p["metrics"]["test"] == p["metrics"]["samples"]
