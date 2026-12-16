"""SolarSPC-ML prototype API and dashboard host."""

from __future__ import annotations

from pathlib import Path
from uuid import UUID

import os

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import PlainTextResponse
from fastapi.staticfiles import StaticFiles

from . import datasets, forecast, model, simulation, spc

BASE_DIR = Path(__file__).resolve().parent
# Next.js static export: copied to app/web in the image, or built locally into frontend/out.
WEB_DIR = Path(os.environ.get("WEB_DIR", BASE_DIR / "web"))
if not WEB_DIR.exists():
    WEB_DIR = BASE_DIR.parent / "frontend" / "out"

app = FastAPI(
    title="SolarSPC-ML",
    description="Statistical process control and defect-risk prototype for solar PV manufacturing",
    version="0.3.0",
)


def _clamp(value: float, low: float = 0.0, high: float = 100.0) -> float:
    return max(low, min(high, value))


def _health_label(score: float) -> str:
    if score >= 85:
        return "Excellent"
    if score >= 70:
        return "Stable"
    if score >= 50:
        return "Watch"
    return "Critical"


def _pchart_labels(df, cfg: dict, bin_size: int) -> list[str]:
    labels = []
    time_column = cfg["time"]
    for start in range(0, len(df), bin_size):
        if time_column:
            stamp = df[time_column].iloc[start]
            labels.append(stamp.strftime("%d %b %H:%M") if hasattr(stamp, "strftime") else str(stamp))
        else:
            labels.append(f"{start + 1}–{min(start + bin_size, len(df))}")
    return labels


def _severity_rank(alert: dict) -> int:
    return {"high": 0, "medium": 1, "low": 2, "ok": 3}[alert["severity"]]


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "service": "solarspc-ml"}


@app.get("/api/datasets")
def list_datasets() -> list[dict]:
    return [datasets.dataset_meta(cfg) for cfg in datasets.DATASETS.values()]


@app.get("/api/datasets/{dataset_id}/analyze")
def analyze(
    dataset_id: str,
    param: str | None = Query(default=None),
    group: str | None = Query(default=None),
    window: int = Query(default=2000, ge=100, le=20000),
    subgroup: int = Query(default=5, ge=2, le=10),
) -> dict:
    return build_analysis(dataset_id, param, group, window, subgroup)


@app.post("/api/datasets/{dataset_id}/live")
def live(
    dataset_id: str,
    session: UUID,
    param: str | None = None,
    group: str | None = None,
    window: int = Query(default=2000, ge=100, le=20000),
    subgroup: int = Query(default=5, ge=2, le=10),
    inject: bool = False,
) -> dict:
    return build_analysis(dataset_id, param, group, window, subgroup, session, inject)


def build_analysis(dataset_id, param, group, window, subgroup, session=None, inject=False):
    if dataset_id not in datasets.DATASETS:
        raise HTTPException(status_code=404, detail="unknown dataset")

    cfg = datasets.DATASETS[dataset_id]
    meta = datasets.dataset_meta(cfg)
    if not meta["available"]:
        raise HTTPException(status_code=503, detail=f"dataset file missing: {meta['source']}")

    available_params = [p["key"] for p in cfg["params"]]
    param = param or cfg["default_param"]
    if param not in available_params:
        raise HTTPException(status_code=400, detail=f"param must be one of {available_params}")

    if group and group not in meta["groups_values"]:
        raise HTTPException(status_code=400, detail="unknown tool group")

    stream = None
    live_info = None
    if session:
        stream = simulation.session(session, dataset_id, group or None)
        df, live_info, prediction = stream.snapshot(param, window, inject)
        meta["rows"] = min(live_info["sequence"], simulation.CAPACITY)
    else:
        df = datasets.filter_frame(dataset_id, group, window)

    outcome_column = cfg["outcome"]["column"]
    working = df.dropna(subset=[param, outcome_column]).reset_index(drop=True)
    if len(working) < 30:
        raise HTTPException(status_code=422, detail="not enough complete rows in this window")

    values = [float(v) for v in working[param].tolist()]
    outcomes = model._binary(working[outcome_column]).tolist()
    bin_size = 25 if stream else cfg["bin_size"]

    try:
        charts = {
            **spc.xbar_r(values, subgroup),
            "s": spc.s_chart(values, subgroup),
            **spc.individuals(values),
            "ewma": spc.ewma(values),
            "cusum": spc.cusum(values),
            "pchart": spc.p_chart(
                outcomes, bin_size=bin_size, labels=_pchart_labels(working, cfg, bin_size)
            ),
            "trend": stream.trend(values, param) if stream else forecast.chart(
                values, forecast.historical_model(dataset_id, group, param)
            ),
        }
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if stream:
        prediction["level"] = model.risk_level(prediction["risk"], prediction["base_rate"])
    else:
        prediction = model.predict_risk(working, cfg)

    defects = int(sum(outcomes))
    defect_rate = defects / len(outcomes)

    ooc = 0
    total = 0
    for key in ("xbar", "r", "s", "individuals", "moving_range", "ewma", "cusum", "pchart"):
        points = charts[key]["points"]
        ooc += sum(1 for p in points if p["ooc"])
        total += len(points)
    ooc_share = ooc / total if total else 0.0

    health_score = 100 * (1 - defect_rate * 0.8) * (1 - ooc_share * 0.5)
    if charts["ewma"]["points"][-1]["ooc"]:
        health_score -= 10
    if charts["cusum"]["points"][-1]["ooc"]:
        health_score -= 10
    health_score = _clamp(health_score)

    alerts: list[dict] = []
    warning = forecast.crossing(charts["trend"], charts["individuals"])
    if warning:
        alerts.append(warning)
    ewma_last = charts["ewma"]["points"][-1]
    if ewma_last["ooc"]:
        alerts.append(
            {
                "severity": "high",
                "title": "EWMA out of control",
                "detail": f"{param} smoothed value {ewma_last['value']:.2f} is outside "
                f"[{ewma_last['lcl']:.2f}, {ewma_last['ucl']:.2f}].",
            }
        )
    cusum_last = charts["cusum"]["points"][-1]
    if cusum_last["ooc"]:
        alerts.append(
            {
                "severity": "high",
                "title": "CUSUM drift signal",
                "detail": f"Cumulative deviation reached C+={cusum_last['cplus']:.2f} / "
                f"C-={cusum_last['cminus']:.2f} (limit {charts['cusum']['h']:.2f}).",
            }
        )
    p_last = charts["pchart"]["points"][-1]
    if p_last["ooc"]:
        alerts.append(
            {
                "severity": "medium",
                "title": f"{cfg['outcome']['label'].capitalize()} proportion out of control",
                "detail": f"Last bin {p_last['defects']}/{p_last['n']} = {p_last['p'] * 100:.1f}% "
                f"outside [{p_last['lcl'] * 100:.1f}%, {p_last['ucl'] * 100:.1f}%].",
            }
        )
    recent = charts["xbar"]["points"][-10:]
    recent_ooc = sum(1 for p in recent if p["ooc"])
    if recent_ooc:
        alerts.append(
            {
                "severity": "medium",
                "title": "Subgroup means outside limits",
                "detail": f"{recent_ooc} of the last {len(recent)} subgroup means are out of control.",
            }
        )
    if prediction.get("available"):
        level = prediction["level"]
        detail = (
            f"{prediction['risk_pct']}% expected outcome rate against a "
            f"{prediction['base_rate'] * 100:.1f}% baseline."
        )
        if level == "High":
            alerts.append(
                {"severity": "high", "title": f"High {'simulated' if stream else 'predicted'} {prediction['outcome']} risk", "detail": detail}
            )
        elif level == "Elevated":
            alerts.append(
                {"severity": "medium", "title": f"Elevated {'simulated' if stream else 'predicted'} {prediction['outcome']} risk", "detail": detail}
            )
    slope_pct = charts["trend"]["slope_pct"]
    if abs(slope_pct) >= 0.05:
        direction = "upward" if slope_pct > 0 else "downward"
        alerts.append(
            {
                "severity": "low",
                "title": f"{direction.capitalize()} trend on {param}",
                "detail": f"Fitted slope {slope_pct:+.3f}% of the mean per record.",
            }
        )
    if not alerts:
        alerts.append(
            {
                "severity": "ok",
                "title": "No current alerts",
                "detail": "Review the chart counts for earlier points outside limits.",
            }
        )
    alerts.sort(key=_severity_rank)

    param_meta = next(p for p in cfg["params"] if p["key"] == param)
    unit = param_meta["unit"]
    health_score = round(health_score, 1)
    summary = {
        "rows": int(len(working)),
        "rows_available": int(meta["rows"] or 0),
        "param": {**param_meta, "mean": round(sum(values) / len(values), 4),
                  "std": round(spc._std(values), 4),
                  "min": round(min(values), 4), "max": round(max(values), 4),
                  "latest": round(values[-1], 4)},
        "outcome": cfg["outcome"]["label"],
        "defects": defects,
        "defect_rate": defect_rate,
        "control_share": 1 - ooc_share,
        "health": round(health_score, 1),
        "health_label": _health_label(health_score),
        "unit": unit,
        "time_start": str(working[cfg["time"]].iloc[0]) if cfg["time"] else None,
        "time_end": str(working[cfg["time"]].iloc[-1]) if cfg["time"] else None,
        "group": group or "All",
    }

    return {
        "live": live_info,
        "dataset": {
            "id": cfg["id"],
            "name": cfg["name"],
            "subtitle": cfg["subtitle"],
            "outcome_label": cfg["outcome"]["label"],
            "source": "Simulation" if stream else cfg["source"],
        },
        "filter": {
            "param": param,
            "param_label": param_meta["label"],
            "unit": unit,
            "group": group or "All",
            "window": window,
            "subgroup": subgroup,
            "bin_size": bin_size,
        },
        "summary": summary,
        "charts": charts,
        "prediction": prediction,
        "alerts": alerts,
    }


# Mounted last so /api and /docs routes take precedence.
if WEB_DIR.exists():
    app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")
else:

    @app.get("/", include_in_schema=False)
    def dashboard_missing() -> PlainTextResponse:
        return PlainTextResponse(
            "Dashboard build not found. Run `bun run build` in frontend/ or use docker compose.",
            status_code=503,
        )
