"""Lightweight defect-risk model for the prototype.

This is deliberately a small, explainable logistic regression, not a tuned
production model. It exists to show how process telemetry becomes a risk score
and which parameters push that score up or down.
"""

from __future__ import annotations

import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score, roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

MIN_ROWS = 60

HINTS = {
    "Temperature": "temperature controller, thermocouple and heater response",
    "Humidity": "chamber humidity control and drying",
    "Vacuum": "vacuum pump, seals and leak rate",
    "Pressure": "chamber pressure controller and exhaust",
    "Gas": "mass-flow-controller calibration and gas supply",
    "Flow": "mass-flow-controller calibration and gas supply",
    "RF_Power": "RF generator matching network and power delivery",
    "Particle": "particle contamination, filters and wafer handling",
    "Vibration": "stage/robot mounting and drive-train health",
    "Alignment": "stage alignment calibration and wafer placement",
    "Rotation": "spindle speed control and bearing condition",
    "Speed": "web drive tension and motor control",
    "Etch": "etch depth recipe and bath concentration",
    "Stage": "stage temperature control",
}


def _binary(series: pd.Series) -> pd.Series:
    if series.dtype == bool:
        return series.astype(int)
    numeric = pd.to_numeric(series, errors="coerce")
    if numeric.notna().any():
        return (numeric.fillna(0) > 0).astype(int)
    return (
        series.astype(str).str.strip().str.lower().isin(["true", "yes", "1", "1.0"]).astype(int)
    )


def predict_risk(df: pd.DataFrame, cfg: dict) -> dict:
    features = [f for f in cfg["features"] if f in df.columns]
    outcome = cfg["outcome"]["column"]
    label = cfg["outcome"]["label"]

    if len(df) < MIN_ROWS or outcome not in df.columns or len(features) < 2:
        return {
            "available": False,
            "outcome": label,
            "reason": f"need at least {MIN_ROWS} rows and two process features",
        }

    working = df.dropna(subset=features).copy()
    if len(working) < MIN_ROWS:
        return {"available": False, "outcome": label, "reason": "too many missing values"}

    X = working[features].astype(float)
    y = _binary(working[outcome])
    if y.nunique() < 2:
        return {
            "available": False,
            "outcome": label,
            "reason": "outcome has only one class in this window",
        }

    split = int(len(working) * 0.75)
    if y.iloc[:split].nunique() < 2 or y.iloc[split:].nunique() < 2:
        split = len(working) - max(15, int(len(working) * 0.1))

    X_train, X_test = X.iloc[:split], X.iloc[split:]
    y_train, y_test = y.iloc[:split], y.iloc[split:]

    model = make_pipeline(
        StandardScaler(),
        LogisticRegression(max_iter=1000),
    )
    model.fit(X_train, y_train)

    metrics: dict = {"samples": int(len(working)), "train": int(len(X_train)), "test": int(len(X_test))}
    if len(X_test) >= 5:
        predicted = model.predict(X_test)
        metrics["balanced_accuracy"] = round(float(balanced_accuracy_score(y_test, predicted)), 3)
        if y_test.nunique() == 2:
            metrics["roc_auc"] = round(float(roc_auc_score(y_test, model.predict_proba(X_test)[:, 1])), 3)
        else:
            metrics["roc_auc"] = None
    else:
        metrics["balanced_accuracy"] = None
        metrics["roc_auc"] = None

    recent = X.tail(min(30, len(X)))
    risk = float(model.predict_proba(recent)[:, 1].mean())
    base_rate = float(y.mean())
    ratio = risk / base_rate if base_rate else 0.0
    if ratio >= 2.0:
        level = "High"
    elif ratio >= 1.25:
        level = "Elevated"
    else:
        level = "Low"

    skill = "weak"
    if metrics["roc_auc"] is not None:
        skill = "strong" if metrics["roc_auc"] >= 0.75 else "moderate" if metrics["roc_auc"] >= 0.6 else "weak"

    coefficients = model.named_steps["logisticregression"].coef_[0]
    means = X.mean()
    latest = X.tail(1).iloc[0]
    order = sorted(range(len(features)), key=lambda i: abs(coefficients[i]), reverse=True)
    drivers = []
    for i in order[:4]:
        feature = features[i]
        coef = float(coefficients[i])
        drivers.append(
            {
                "feature": feature,
                "impact": round(abs(coef), 3),
                "direction": "increases" if coef > 0 else "decreases",
                "latest": round(float(latest[feature]), 3),
                "mean": round(float(means[feature]), 3),
            }
        )

    hint = next((text for key, text in HINTS.items() if key.lower() in features[order[0]].lower()), None)
    driver = features[order[0]]
    if level == "High":
        action = "hold the batch for inspection and review the top drivers before release"
    elif level == "Elevated":
        action = "tighten monitoring on the top drivers and verify the last few batches"
    else:
        action = "continue normal monitoring"

    recommendation = (
        f"{label.capitalize()} risk is {level.lower()} ({risk * 100:.1f}% vs {base_rate * 100:.1f}% baseline). "
        f"{action.capitalize()}. Strongest signal: {driver} ({drivers[0]['direction']} risk)."
    )
    if hint:
        recommendation += f" Check {hint}."

    note = (
        "Prototype logistic regression trained on the most recent 75% of the current window. "
        "Advisory only — it is not validated on EMMVEE production data."
    )
    if skill == "weak":
        note += " Model skill is weak on this window (ROC-AUC near 0.5); treat the score as illustrative."

    return {
        "available": True,
        "outcome": label,
        "risk": round(risk, 4),
        "risk_pct": round(risk * 100, 1),
        "base_rate": round(base_rate, 4),
        "level": level,
        "skill": skill,
        "metrics": metrics,
        "drivers": drivers,
        "recommendation": recommendation,
        "note": note,
    }
