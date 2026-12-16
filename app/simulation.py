"""Clock-driven, per-session simulations. Source frames are never modified."""

import time
import uuid
from functools import lru_cache
from threading import Lock

import numpy as np
import pandas as pd
from scipy.signal import lfilter

from . import datasets, forecast

RATE = 2
WARMUP = 600
CAPACITY = 20000
DURATION = 72
FAILURE_START = 26
FAILURE_END = 56
RISK_HORIZON = 30


def persistence(dataset_id):
    return 0.96 if dataset_id == "roll-to-roll" else 0.0


def drift(age, rise, hold, recovery):
    return np.clip(np.minimum(age / rise, (rise + hold + recovery - age) / recovery), 0, 1)


@lru_cache(maxsize=2)
def simulation_model(dataset_id):
    """Learn from independent nominal runs and varied upward and downward excursions."""
    rng = np.random.default_rng(731)
    rho = persistence(dataset_id)
    noise = rng.normal(size=16000)
    signal = lfilter([np.sqrt(1 - rho**2)], [1, -rho], noise)
    for start in range(100, len(signal) - 120, 180):
        height = rng.choice([-1, 1]) * rng.uniform(4, 8)
        profile = drift(np.arange(120), rng.integers(18, 50), rng.integers(10, 35), rng.integers(12, 35))
        signal[start:start + 120] += height * profile
    return forecast.train(signal)


class Simulation:
    def __init__(self, dataset_id, group, seed=None):
        self.lock = Lock()
        self.run_id = uuid.uuid4().hex
        self.group = group or ""
        self.injections = []
        self.dataset_id = dataset_id
        self.cfg = datasets.DATASETS[dataset_id]
        self.rng = np.random.default_rng(seed)
        self.columns = self.cfg["features"]
        self.outcome = self.cfg["outcome"]["column"]
        source = datasets.filter_frame(dataset_id, group, 0)
        source = source.dropna(subset=self.columns + [self.outcome])
        self.samples = source[self.columns].to_numpy(float)
        self.flags = source[self.outcome].to_numpy(int)
        self.center = self.samples.mean(axis=0)
        sigma = self.samples.std(axis=0)
        self.fixed = sigma < 1e-10
        self.scale = np.where(self.fixed, np.maximum(abs(self.center) * 0.001, 1e-6), sigma)
        self.state = self.rng.normal(size=len(self.columns))
        self.frame = pd.DataFrame()
        self.count = 0
        self.start = time.monotonic()
        self.epoch = pd.Timestamp.now(tz="UTC") - pd.Timedelta(seconds=WARMUP / RATE)
        self.event = None
        self.append(WARMUP)

    @property
    def run(self):
        return {
            "run_id": self.run_id, "dataset_id": self.dataset_id, "group": self.group,
            "epoch_ms": int(self.epoch.value // 1_000_000), "rate": RATE, "warmup": WARMUP,
        }

    def append(self, size):
        indices = self.rng.integers(len(self.samples), size=size)
        innovations = (self.samples[indices] - self.center) / self.scale
        noise = self.rng.normal(size=innovations.shape)
        innovations[:, self.fixed] = noise[:, self.fixed]
        rho = persistence(self.dataset_id)
        readings, _ = lfilter(
            [np.sqrt(1 - rho**2)], [1, -rho], 0.995 * innovations + 0.1 * noise,
            axis=0, zi=(rho * self.state)[None, :],
        )
        self.state = readings[-1].copy()
        flags = self.flags[indices]
        ticks = np.arange(self.count + 1, self.count + size + 1)
        if self.event:
            start, param = self.event
            age = ticks - start
            readings[:, self.columns.index(param)] += 6 * drift(age, 32, 20, 20)
            flags[(age >= FAILURE_START) & (age <= FAILURE_END)] = 1
            if age[-1] >= DURATION:
                self.event = None

        batch = pd.DataFrame(self.center + readings * self.scale, columns=self.columns)
        if "Particle_Count" in batch:
            batch["Particle_Count"] = batch["Particle_Count"].clip(lower=0).round()
        batch[self.outcome] = flags
        # Trace columns: absolute record number and simulated UTC timestamp, for every line.
        batch["_seq"] = ticks
        batch["_time"] = self.epoch + pd.to_timedelta(ticks / RATE, unit="s")
        if self.cfg["time"]:
            batch[self.cfg["time"]] = batch["_time"]
        self.frame = pd.concat([self.frame, batch], ignore_index=True).tail(CAPACITY)
        self.count += size

    def snapshot(self, param, window, inject):
        with self.lock:
            pending = WARMUP + int((time.monotonic() - self.start) * RATE) - self.count
            if pending > 0:
                self.count += max(0, pending - CAPACITY)
                self.append(min(pending, CAPACITY))
            if inject and not self.event:
                self.event = self.count, param
                self.injections.append({
                    "seq": self.count, "param": param,
                    "time": self.epoch + pd.Timedelta(seconds=self.count / RATE),
                })
            baseline = float((self.flags > 0).mean())
            first = self.count - self.event[0] + 1 if self.event else None
            forced = 0 if first is None else max(
                0, min(first + RISK_HORIZON - 1, FAILURE_END) - max(first, FAILURE_START) + 1
            )
            risk = (forced + (RISK_HORIZON - forced) * baseline) / RISK_HORIZON
            prediction = {
                "available": True,
                "outcome": self.cfg["outcome"]["label"],
                "risk": risk,
                "risk_pct": round(100 * risk, 1),
                "base_rate": baseline,
                "mode": "scenario",
                "horizon": RISK_HORIZON,
                "forced_records": forced,
                "recommendation": "Review the simulated measurements and control charts.",
                "note": "Uses the scenario schedule and source outcome rate. The separate ML forecast uses observed measurements.",
            }
            return self.frame.tail(window).reset_index(drop=True), {
                "sequence": self.count,
                "anomaly": self.event[1] if self.event else None,
            }, prediction

    def trend(self, values, param):
        index = self.columns.index(param)
        center, scale = self.center[index], self.scale[index]
        return forecast.chart(values, simulation_model(self.dataset_id), center, scale)


@lru_cache(maxsize=12)
def session(token, dataset_id, group):
    return Simulation(dataset_id, group)
