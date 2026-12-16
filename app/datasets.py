"""Dataset registry and loaders for the SolarSPC-ML prototype."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

import pandas as pd

DATA_DIR = Path(os.environ.get("DATA_DIR", Path(__file__).resolve().parent.parent / "Datasets"))

ROLL_TO_ROLL = (
    "deposition and machine condition dataset/A Printing-Inspired Digital Twin for the "
    "Self-Driving, High-Throughput, Closed-Loop Optimization of Roll-to-Roll Printed Photovoltaics/"
    "dataset_1.csv"
)

DATASETS: dict[str, dict] = {
    "cell-line": {
        "id": "cell-line",
        "name": "Cell process line",
        "subtitle": "Semiconductor quality control · etching, deposition, lithography",
        "description": (
            "4,219 wafer-level process records with chamber temperature, gas flow, RF power, "
            "vacuum, vibration, particle count and a defect outcome. Used for the full SPC "
            "chart suite and defect-risk prediction."
        ),
        "source": "Datasets/variation,depositon ,rotation/semiconductor_quality_control.csv",
        "path": "variation,depositon ,rotation/semiconductor_quality_control.csv",
        "time": "Timestamp",
        "groups": {"column": "Tool_Type", "label": "Tool"},
        "outcome": {"column": "Defect", "label": "defect"},
        "params": [
            {"key": "Chamber_Temperature", "label": "Chamber temperature", "unit": "°C"},
            {"key": "Vacuum_Pressure", "label": "Vacuum pressure", "unit": "a.u."},
            {"key": "Gas_Flow_Rate", "label": "Gas flow rate", "unit": "a.u."},
            {"key": "RF_Power", "label": "RF power", "unit": "W"},
            {"key": "Particle_Count", "label": "Particle count", "unit": "count"},
            {"key": "Vibration_Level", "label": "Vibration level", "unit": "a.u."},
        ],
        "default_param": "Chamber_Temperature",
        "features": [
            "Chamber_Temperature",
            "Gas_Flow_Rate",
            "RF_Power",
            "Etch_Depth",
            "Rotation_Speed",
            "Vacuum_Pressure",
            "Stage_Alignment_Error",
            "Vibration_Level",
            "UV_Exposure_Intensity",
            "Particle_Count",
        ],
        "bin_size": 200,
    },
    "roll-to-roll": {
        "id": "roll-to-roll",
        "name": "Roll-to-roll printed PV",
        "subtitle": "Digital-twin deposition line · 11,800 printed records",
        "description": (
            "Inline electrode/grid coating conditions from a roll-to-roll printed-photovoltaics "
            "digital twin. The outlier flag stands in for a defect outcome, so the same SPC and "
            "risk logic can be demonstrated on machine-condition telemetry."
        ),
        "source": "Datasets/" + ROLL_TO_ROLL,
        "path": ROLL_TO_ROLL,
        "time": None,
        "groups": None,
        "outcome": {"column": "outlier", "label": "flagged print"},
        "params": [
            {"key": "T_heater1_Electrode", "label": "Electrode heater temperature", "unit": "°C"},
            {"key": "T_air_Electrode", "label": "Electrode air temperature", "unit": "°C"},
            {"key": "Humidity_Electrode", "label": "Electrode humidity", "unit": "%"},
            {"key": "Web_speed_Electrode", "label": "Web speed", "unit": "a.u."},
            {"key": "Flow2_Electrode", "label": "Electrode gas flow", "unit": "a.u."},
            {"key": "T_stage1_Electrode", "label": "Stage 1 temperature", "unit": "°C"},
        ],
        "default_param": "T_air_Electrode",
        "features": [
            "T_heater1_Electrode",
            "T_air_Electrode",
            "Humidity_Electrode",
            "Web_speed_Electrode",
            "T_stage1_Electrode",
            "T_heater1_Grid",
            "T_air_Grid",
            "Humidity_Grid",
            "Flow2_Electrode",
            "Flow3_Grid",
            "Flow0_Active",
            "Flow1_Active",
            "Flow2_Active",
            "Web_speed_Grid",
            "Web_speed_Active",
        ],
        "bin_size": 500,
    },
}


def dataset_meta(cfg: dict) -> dict:
    path = DATA_DIR / cfg["path"]
    meta = {
        "id": cfg["id"],
        "name": cfg["name"],
        "subtitle": cfg["subtitle"],
        "description": cfg["description"],
        "source": cfg["source"],
        "params": cfg["params"],
        "default_param": cfg["default_param"],
        "groups": cfg["groups"],
        "outcome_label": cfg["outcome"]["label"],
        "bin_size": cfg["bin_size"],
        "available": path.exists(),
    }
    try:
        df = get_frame(cfg["id"])
    except Exception:  # file missing or unreadable; the UI still lists the source
        meta["rows"] = None
        meta["groups_values"] = []
        return meta

    meta["rows"] = int(len(df))
    if cfg["groups"]:
        column = cfg["groups"]["column"]
        meta["groups_values"] = sorted(
            str(v) for v in df[column].dropna().unique().tolist()
        )
    else:
        meta["groups_values"] = []
    return meta


@lru_cache(maxsize=4)
def get_frame(dataset_id: str) -> pd.DataFrame:
    if dataset_id not in DATASETS:
        raise KeyError(dataset_id)
    cfg = DATASETS[dataset_id]
    path = DATA_DIR / cfg["path"]
    if not path.exists():
        raise FileNotFoundError(f"dataset file not found: {path}")

    df = pd.read_csv(path)
    # 1-based data row in the source file, kept through sorting so every record stays traceable.
    df["_row"] = range(1, len(df) + 1)
    if cfg["time"]:
        df[cfg["time"]] = pd.to_datetime(df[cfg["time"]], errors="coerce")
        df = df.dropna(subset=[cfg["time"]]).sort_values(cfg["time"])

    numeric = [p["key"] for p in cfg["params"]] + cfg["features"] + [cfg["outcome"]["column"]]
    for column in dict.fromkeys(numeric):
        if column in df.columns:
            df[column] = pd.to_numeric(df[column], errors="coerce")

    return df.reset_index(drop=True)


def filter_frame(dataset_id: str, group: str | None, window: int) -> pd.DataFrame:
    cfg = DATASETS[dataset_id]
    df = get_frame(dataset_id)
    if group and cfg["groups"]:
        df = df[df[cfg["groups"]["column"]].astype(str) == group]
    if window and len(df) > window:
        df = df.tail(window)
    return df.reset_index(drop=True)
