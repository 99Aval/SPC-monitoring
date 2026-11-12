"""Smoke test for the API, skipped when the datasets are not mounted."""

import pytest
from fastapi.testclient import TestClient

from app import datasets
from app.main import app

client = TestClient(app)


def _has_data(dataset_id: str) -> bool:
    return (datasets.DATA_DIR / datasets.DATASETS[dataset_id]["path"]).exists()


def test_health():
    assert client.get("/api/health").json()["status"] == "ok"


def test_dataset_list():
    response = client.get("/api/datasets")
    assert response.status_code == 200
    assert {item["id"] for item in response.json()} == {"cell-line", "roll-to-roll"}


def test_analyze_returns_all_charts():
    if not _has_data("cell-line"):
        pytest.skip("cell-line dataset is not mounted")
    response = client.get(
        "/api/datasets/cell-line/analyze", params={"window": 600, "subgroup": 5}
    )
    assert response.status_code == 200
    body = response.json()
    assert set(body["charts"]) == {
        "xbar",
        "r",
        "s",
        "individuals",
        "moving_range",
        "ewma",
        "cusum",
        "pchart",
        "trend",
    }
    assert 0 <= body["summary"]["health"] <= 100
    assert body["summary"]["rows"] == 600
    assert body["alerts"]


def test_unknown_dataset():
    assert client.get("/api/datasets/nope/analyze").status_code == 404
