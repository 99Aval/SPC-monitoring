"""First-alarm timing of the forecast warning against classical charts.

Reproduces Table VI and Fig. 5 of the SolarSPC-ML paper. It replays the
cell-line warning experiment from benchmarks.py (seeds 1000-1099, 600 warm-up
records, 100 ordinary records, then one scripted excursion) and, on every
snapshot, also evaluates the latest point of the Individuals, EWMA and CUSUM
charts exactly as the dashboard does.

Run from the project root:
    uv run --locked python -m compare_charts
    uv run --locked --with matplotlib python -m compare_charts --figure fig5.png
"""

import argparse

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

from app import datasets, forecast, simulation, spc
from app.forecast import LOOKBACK

SIGNALS = ("Forecast warning", "Individuals", "EWMA", "CUSUM")
WARMUP, ORDINARY, EXCURSION, FORCED = 600, 100, 26, 26


def run(dataset_id="cell-line", trials=100):
    param = datasets.DATASETS[dataset_id]["default_param"]
    model = simulation.simulation_model(dataset_id)
    first = {name: [] for name in SIGNALS}
    nominal = dict.fromkeys(SIGNALS, 0)
    for seed in range(1000, 1000 + trials):
        stream = simulation.Simulation(dataset_id, None, seed)
        stream.append(ORDINARY)
        stream.event = stream.count, param
        stream.append(EXCURSION)
        values = stream.frame[param].to_numpy()
        index = stream.columns.index(param)
        center, scale = stream.center[index], stream.scale[index]
        histories = sliding_window_view(values, LOOKBACK)[WARMUP - LOOKBACK:-1]
        predictions = center + scale * model.predict((histories - center) / scale)
        seen = {}
        for step, row in enumerate(predictions):
            x = values[:WARMUP + step].tolist()
            ind = spc.individuals(x)["individuals"]
            outside = ind["points"][-1]["ooc"]
            alarms = {
                "Forecast warning": not outside and forecast.sustained_crossing(
                    row.round(6).tolist(), ind["lcl"], ind["ucl"]) is not None,
                "Individuals": outside,
                "EWMA": spc.ewma(x)["points"][-1]["ooc"],
                "CUSUM": spc.cusum(x)["points"][-1]["ooc"],
            }
            for name, fired in alarms.items():
                if not fired:
                    continue
                if step < ORDINARY:
                    nominal[name] += 1
                elif step > ORDINARY and name not in seen:
                    seen[name] = step - ORDINARY
        for name in SIGNALS:
            first[name].append(seen.get(name))
    return first, nominal, trials


def summarize(first, nominal, trials):
    print("Signal, fired/runs, median (IQR) records after injection, "
          "median lead before forced flags, nominal alarms per", 100 * trials)
    for name in SIGNALS:
        hits = np.array([v for v in first[name] if v is not None], float)
        q1, med, q3 = np.percentile(hits, [25, 50, 75])
        before = int(np.sum(hits < FORCED))
        print(f"{name}: {len(hits)}/{trials}, {med:g} ({q1:g}-{q3:g}), "
              f"lead {FORCED - med:g}, before forced flags {before}, nominal {nominal[name]}")
    warn = first["Forecast warning"]
    for name in SIGNALS[1:]:
        pairs = [(a, b) for a, b in zip(warn, first[name]) if a is not None and b is not None]
        earlier = sum(a < b for a, b in pairs)
        ties = sum(a == b for a, b in pairs)
        print(f"Forecast vs {name}: earlier {earlier}, ties {ties}, later {len(pairs) - earlier - ties}")


def figure(first, nominal, path):
    import matplotlib.pyplot as plt

    fig, (a, b) = plt.subplots(1, 2, figsize=(7.6, 2.8))
    data = [[v for v in first[name] if v is not None] for name in SIGNALS]
    a.boxplot(data, orientation="horizontal", tick_labels=SIGNALS, widths=0.5)
    a.axvline(FORCED, color="tab:red", linestyle="--", linewidth=1)
    a.set_xlabel("Records after injection")
    a.set_title("(a) First alarm", fontsize=9)
    a.invert_yaxis()
    b.barh(SIGNALS, [nominal[name] for name in SIGNALS], color="tab:blue")
    b.set_xlabel("In-control alarms per 10,000 snapshots")
    b.set_title("(b) Nominal alarms", fontsize=9)
    b.invert_yaxis()
    fig.tight_layout()
    fig.savefig(path, dpi=300)
    print("saved", path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--trials", type=int, default=100)
    parser.add_argument("--figure", help="also save Fig. 5 here (needs matplotlib)")
    args = parser.parse_args()
    results = run(trials=args.trials)
    summarize(*results)
    if args.figure:
        figure(results[0], results[1], args.figure)
