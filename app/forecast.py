"""Direct multi-horizon forecasts with chronological stacking and error calibration."""

from dataclasses import dataclass
from functools import lru_cache

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view
from scipy.optimize import minimize
from sklearn.ensemble import ExtraTreesRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from . import datasets, spc

LOOKBACK = 32
HORIZON = 20


def features(history):
    columns = [history[:, -8:], np.diff(history[:, -5:])]
    for length in (4, 8, 16, LOOKBACK):
        tail = history[:, -length:]
        half = length // 2
        columns.extend([
            tail.mean(axis=1),
            tail.std(axis=1),
            tail[:, half:].mean(axis=1) - tail[:, :half].mean(axis=1),
            np.diff(tail).std(axis=1),
        ])
    return np.column_stack(columns)


@dataclass
class Forecaster:
    forest: ExtraTreesRegressor
    ridge: object
    center: float
    scale: float
    persistent: bool
    weights: np.ndarray
    band: np.ndarray

    def candidates(self, history):
        x = features(history)
        last = history[:, -1:]
        anchor = last if self.persistent else 0
        trees = self.forest.predict(x) + anchor
        linear = self.ridge.predict(x) + anchor
        return np.stack([trees, linear, np.broadcast_to(last, trees.shape), np.zeros_like(trees)], axis=-1)

    def predict(self, history):
        normalized = (np.asarray(history) - self.center) / self.scale
        return self.center + self.scale * (self.candidates(normalized) @ self.weights)


def train(series):
    values = np.asarray(series, dtype=float)
    split, calibration = int(len(values) * 0.6), int(len(values) * 0.8)
    center = float(values[:split].mean())
    scale = float(values[:split].std()) or 1.0
    z = (values - center) / scale
    windows = sliding_window_view(z, LOOKBACK + HORIZON)
    # Split by target dates. No prediction target straddles a fold boundary.
    fit = windows[:split - LOOKBACK - HORIZON + 1]
    valid = windows[split - LOOKBACK:calibration - LOOKBACK - HORIZON + 1]
    cal = windows[calibration - LOOKBACK:]
    persistent = spc.lag1_autocorr(z[:split].tolist()) > 0.5
    x = features(fit[:, :LOOKBACK])
    target = fit[:, LOOKBACK:]
    if persistent:
        target = target - fit[:, LOOKBACK - 1:LOOKBACK]
    model = Forecaster(
        ExtraTreesRegressor(n_estimators=48, max_depth=12, min_samples_leaf=6,
                            max_features=0.8, random_state=42).fit(x, target),
        make_pipeline(StandardScaler(), Ridge(alpha=50)).fit(x, target),
        center, scale, persistent, np.full(4, 0.25), np.zeros(HORIZON),
    )
    errors = model.candidates(valid[:, :LOOKBACK]) - valid[:, LOOKBACK:, None]
    flat = errors.reshape(-1, 4)
    covariance = flat.T @ flat / len(flat)
    covariance /= max(np.trace(covariance), 1e-12)
    result = minimize(
        lambda w: w @ covariance @ w, model.weights, method="SLSQP",
        bounds=[(0, 1)] * 4, constraints={"type": "eq", "fun": lambda w: w.sum() - 1},
        options={"ftol": 1e-12},
    )
    if result.success:
        model.weights = result.x
    residuals = model.candidates(cal[:, :LOOKBACK]) @ model.weights - cal[:, LOOKBACK:]
    model.band = scale * np.quantile(abs(residuals), 0.95, axis=0, method="higher")
    return model


@lru_cache(maxsize=24)
def historical_model(dataset_id, group, param):
    series = datasets.filter_frame(dataset_id, group, 0)[param].dropna()
    return train(series) if len(series) >= 300 and series.nunique() > 1 else None


def chart(values, model, center=0.0, scale=1.0):
    result = spc.trend_forecast(values)
    if model is None:
        return result
    history = (np.array([values[-LOOKBACK:]]) - center) / scale
    prediction = center + scale * model.predict(history)[0]
    result["forecast"] = [
        {"i": len(values) + i, "value": round(float(y), 6),
         "lcl": round(float(y - width), 6), "ucl": round(float(y + width), 6)}
        for i, (y, width) in enumerate(zip(prediction, scale * model.band))
    ]
    result["weights"] = dict(zip(("extra_trees", "ridge", "last", "mean"), model.weights.tolist()))
    return result


def sustained_crossing(predictions, lower, upper):
    margin = (upper - lower) / 12
    if margin <= 0:
        return None
    for start in range(len(predictions) - 3):
        run = predictions[start:start + 4]
        if min(run) > upper + margin or max(run) < lower - margin:
            return start
    return None


def crossing(trend, individuals):
    if individuals["points"][-1]["ooc"]:
        return None
    lower, upper = individuals["lcl"], individuals["ucl"]
    predictions = [p["value"] for p in trend["forecast"]]
    start = sustained_crossing(predictions, lower, upper)
    if start is None:
        return None
    return {
        "severity": "high",
        "title": "Forecast control-limit crossing",
        "detail": f"Four projected readings outside [{lower:.5g}, {upper:.5g}] "
                  f"starting at +{start + 1} records. Possible process drift, not a confirmed defect.",
    }
