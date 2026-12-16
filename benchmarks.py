"""Run with uv run python -m benchmarks from the project root."""

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

from app import datasets, forecast, simulation, spc
from app.forecast import HORIZON, LOOKBACK


def historical(dataset_id, param):
    values = datasets.get_frame(dataset_id)[param].dropna().to_numpy(float)
    if np.ptp(values) == 0:
        print(param, "constant")
        return
    split = int(0.8 * len(values))
    model = forecast.train(values[:split])
    origins = range(split, len(values) - HORIZON + 1, HORIZON)
    width = 2000 if dataset_id == "cell-line" else 5000
    history = np.array([values[i - width:i] for i in origins])
    actual = np.array([values[i:i + HORIZON] for i in origins])
    old = np.array([[point["value"] for point in spc.trend_forecast(row.tolist())["forecast"]]
                    for row in history])
    predicted = model.predict(history[:, -LOOKBACK:])
    candidates = [old, history[:, -1:], history.mean(axis=1, keepdims=True), predicted]
    errors = [np.sqrt(np.mean((actual - estimate) ** 2)) for estimate in candidates]
    coverage = np.mean(abs(actual - predicted) <= model.band)
    print(param, len(history), *[f"{v:.6g}" for v in errors], f"{coverage:.1%}")


def simulated(dataset_id, trials=100):
    param = datasets.DATASETS[dataset_id]["default_param"]
    model = simulation.simulation_model(dataset_id)
    leads, before_limit, background = [], 0, 0
    for seed in range(1000, 1000 + trials):
        stream = simulation.Simulation(dataset_id, None, seed)
        stream.append(100)
        stream.event = stream.count, param
        stream.append(26)
        values = stream.frame[param].to_numpy()
        index = stream.columns.index(param)
        center, scale = stream.center[index], stream.scale[index]
        histories = sliding_window_view(values, LOOKBACK)[600 - LOOKBACK:-1]
        predictions = center + scale * model.predict((histories - center) / scale)
        warnings, breaches = [], []
        for step, row in enumerate(predictions):
            x = values[:600 + step]
            centered = x - x.mean()
            rho = centered[:-1] @ centered[1:] / (centered @ centered)
            sigma = (x.std(ddof=1) if rho > spc.AUTOCORR_LIMIT
                     else np.mean(abs(np.diff(x))) / spc.D2_FOR_MR)
            limit = 3 * sigma
            outside = abs(x[-1] - x.mean()) > limit
            if step >= 101 and outside:
                breaches.append(step)
            if not outside and forecast.sustained_crossing(
                row.round(6).tolist(), round(x.mean() - limit, 4), round(x.mean() + limit, 4)
            ) is not None:
                if step < 100:
                    background += 1
                elif step > 100:
                    warnings.append(step)
        if warnings:
            leads.append(126 - warnings[0])
            before_limit += warnings[0] < min(breaches, default=126)
    print(dataset_id, "warned before scripted failures", len(leads), "/", trials,
          "median records ahead", np.median(leads) if leads else None,
          "before first observed breach", before_limit,
          "nominal warnings", background, "/", 100 * trials)


if __name__ == "__main__":
    print("Parameter, origins, RMSE (previous / last / mean / ensemble), interval coverage")
    for key, config in datasets.DATASETS.items():
        for item in config["params"]:
            historical(key, item["key"])
        simulated(key)
