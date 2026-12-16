from uuid import uuid4

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import datasets, forecast, simulation
from app.main import app


@pytest.mark.parametrize("line", ["cell-line", "roll-to-roll"])
def test_live_snapshot_and_recovery(line):
    cfg = datasets.DATASETS[line]
    if not (datasets.DATA_DIR / cfg["path"]).exists():
        pytest.skip("dataset unavailable")
    original = datasets.get_frame(line).copy()
    token = uuid4()
    path = f"/api/datasets/{line}/live"
    args = {"session": token.hex, "window": 1200, "subgroup": 4}
    client = TestClient(app)
    start = client.post(path, params=args).json()
    assert start["live"]["anomaly"] is None
    assert start["dataset"]["source"] == "Simulation"
    assert len(start["charts"]["trend"]["forecast"]) == 20
    assert len(start["charts"]["trend"]["weights"]) == 4
    event = client.post(path, params={**args, "inject": True}).json()
    assert event["live"]["anomaly"] == cfg["default_param"]
    assert event["prediction"]["risk_pct"] > start["prediction"]["risk_pct"]
    other = client.post(path, params={"session": str(uuid4())}).json()
    assert other["live"]["anomaly"] is None
    stream = simulation.session(token, line, None)
    stream.start -= 20
    active = client.post(path, params=args).json()
    assert active["live"]["sequence"] >= event["live"]["sequence"] + 40
    assert active["prediction"]["risk_pct"] > event["prediction"]["risk_pct"]
    n = active["summary"]["rows"]
    charts = active["charts"]
    assert len(charts["individuals"]["points"]) == len(charts["trend"]["points"]) == n
    assert len(charts["moving_range"]["points"]) == n - 1
    for name in ("xbar", "r", "s"):
        assert len(charts[name]["points"]) == n // 4
    for name in ("ewma", "cusum"):
        assert len(charts[name]["points"]) == n
    assert charts["pchart"]["total_units"] == n
    assert stream.frame[stream.outcome].tail(10).all()
    stream.start -= 22
    recovered = client.post(path, params=args).json()
    assert recovered["live"]["anomaly"] is None
    assert recovered["prediction"]["risk_pct"] == start["prediction"]["risk_pct"]
    assert datasets.get_frame(line).equals(original)


def test_live_input_validation():
    client = TestClient(app)
    path = "/api/datasets/cell-line/live"
    assert client.post(path).status_code == 422
    assert client.post(path, params={"session": str(uuid4()), "window": 10}).status_code == 422


def test_calibration_does_not_change_point_prediction():
    values = np.random.default_rng(3).normal(size=600)
    changed = values.copy()
    changed[480:] += 10
    first = forecast.train(values)
    second = forecast.train(changed)
    history = values[None, -forecast.LOOKBACK:]
    np.testing.assert_allclose(first.predict(history), second.predict(history))
    assert np.all(second.band > first.band)


def test_sustained_warning():
    assert forecast.sustained_crossing([0, 5, 5, 5, 0], -3, 3) is None
    assert forecast.sustained_crossing([0, -5, -5, -5, -5], -3, 3) == 1
