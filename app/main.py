"""SolarSPC-ML prototype API and dashboard host."""

from __future__ import annotations

from pathlib import Path
from uuid import UUID

import os

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

import statistics
from datetime import datetime, timezone
import pandas as pd
from . import datasets, events, forecast, model, simulation, spc, store

from .lab.api import router as lab_router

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
def _epoch_ms(stamps: pd.Series) -> list[int]:
    origin = pd.Timestamp("1970-01-01", tz=stamps.dt.tz)
    return [int(v) for v in ((stamps - origin) // pd.Timedelta(milliseconds=1)).tolist()]
def _trace(working, cfg: dict, live: bool, horizon: int) -> dict:
    """Record ids and timestamps behind every plotted position, sent once instead of per chart point.
    Simulated records carry a UTC clock. Stored cell records carry the naive source clock. Stored printed PV
    has no timestamps in the CSV, so only the source row is reported and none is invented."""
    if live:
        ids, stamps, clock = working["_seq"], working["_time"], "utc"
    else:
        ids = working["_row"]
        stamps = working[cfg["time"]] if cfg["time"] else None
        clock = "source" if cfg["time"] else None
    ids = [int(v) for v in ids.tolist()]
    times = _epoch_ms(stamps) if stamps is not None else None
    future_ids = future_times = step = None
    if live:
        future_ids = [ids[-1] + k for k in range(1, horizon + 1)]
        step = 1000 / simulation.RATE
    elif times and len(times) > 1:
        step = statistics.median(b - a for a, b in zip(times[-201:-1], times[-200:]))
    if times is not None and step:
        future_times = [round(times[-1] + k * step) for k in range(1, horizon + 1)]
    return {
        "origin": "simulated" if live else "stored",
        "clock": clock,
        "id_label": "Record" if live else "CSV row",
        "ids": ids,
        "ordered": all(a < b for a, b in zip(ids, ids[1:])),
        "times": times,
        "future": {"ids": future_ids, "times": future_times, "step_ms": step},
    }
def _signals(charts: dict, trace: dict, param: str, window: int, subgroup: int, bin_size: int,
             outcome: str, unit: str) -> list[dict]:
    """Chart episodes with record ids and timestamps attached."""
    ids, times = trace["ids"], trace["times"]
    out = []
    for ep in events.detect(charts, len(ids), subgroup, bin_size):
        first, last = ep["first"], ep["last"]
        out.append({
            **ep,
            "first_seq": ids[first], "last_seq": ids[last],
            "first_ms": times[first] if times else None, "last_ms": times[last] if times else None,
            "severity": events.SEVERITY[ep["chart"]],
            "title": events.title(ep["chart"], outcome),
            "detail": events.describe(ep["chart"], ep["points"], ep["extreme"], unit),
            "context": {
                "window": window, "subgroup": subgroup, "bin_size": bin_size, "unit": unit,
                "sigma_method": charts["individuals"]["sigma_method"], "extreme": ep["extreme"],
            },
        })
    return out
def _stored_events(signals: list[dict], trace: dict, generated_at: str, limit: int = 300) -> dict:
    """Stored episodes are recomputed from the CSV, so they are listed but not written to the database."""
    listed = [
        {
            "id": f"stored-{n}", "origin": "stored", "run": None, "kind": "signal", "chart": s["chart"],
            "param": s["param"], "severity": s["severity"], "title": s["title"], "detail": s["detail"],
            "first_record": s["first_seq"], "last_record": s["last_seq"],
            "start": s["first_ms"], "end": s["last_ms"], "points": s["points"],
            "status": "active" if s["active"] else "ended",
            "detected_at": generated_at, "detected_record": trace["ids"][-1], "updated_at": generated_at,
            "context": s["context"],
        }
        for n, s in enumerate(signals, start=1)
    ]
    listed.sort(key=lambda e: e["last_record"] if e["start"] is None else e["end"], reverse=True)
    return {"origin": "stored", "persistent": False, "total": len(listed), "events": listed[:limit],
            "runs": [], "run": None}
def _live_states(warning: dict | None, prediction: dict, param: str, trace: dict, charts: dict) -> list[dict]:
    states = [{
        "kind": "forecast", "param": param, "active": warning is not None,
        "severity": "high", "title": "Forecast control-limit crossing",
        "detail": warning["detail"] if warning else "",
        "context": {"limits": [charts["individuals"]["lcl"], charts["individuals"]["ucl"]],
                    "horizon": charts["trend"]["horizon"], "method": "sensor-only forecast"},
    }]
    level = prediction.get("level")
    elevated = prediction.get("available") and level in ("High", "Elevated")
    states.append({
        "kind": "risk", "param": "", "active": bool(elevated),
        "severity": "high" if level == "High" else "medium",
        "title": f"{level} simulated {prediction.get('outcome')} risk" if elevated else "",
        "detail": (f"{prediction['risk_pct']}% expected outcome rate against a "
                   f"{prediction['base_rate'] * 100:.1f}% baseline.") if elevated else "",
        "context": {"risk_pct": prediction.get("risk_pct"), "base_rate": prediction.get("base_rate"),
                    "horizon": prediction.get("horizon"), "scripted_records": prediction.get("forced_records"),
                    "method": "scenario schedule, not the forecast"},
    })
    return states
def _injections(stream, label: dict) -> list[dict]:
    out = []
    for item in list(stream.injections):
        start = int(item["time"].value // 1_000_000)
        out.append({
            "seq": item["seq"], "param": item["param"], "ms": start,
            "end_seq": item["seq"] + simulation.DURATION,
            "end_ms": start + round(simulation.DURATION * 1000 / simulation.RATE),
            "title": f"Excursion injected on {label.get(item['param'], item['param'])}",
            "detail": f"Scripted {simulation.DURATION}-record excursion. Outcome flags are forced on records "
                      f"{simulation.FAILURE_START} to {simulation.FAILURE_END} after injection.",
            "context": {"scripted": True, "duration": simulation.DURATION,
                        "outcomes_from": simulation.FAILURE_START, "outcomes_to": simulation.FAILURE_END},
        })
    return out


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

    trace = _trace(working, cfg, bool(stream), len(charts["trend"]["forecast"]))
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
    generated_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    signals = _signals(charts, trace, param, window, subgroup, bin_size, cfg["outcome"]["label"], unit)
    if stream:
        store.record(
            stream.run, (trace["ids"][-1], trace["times"][-1]), param, signals,
            _live_states(warning, prediction, param, trace, charts),
            _injections(stream, {p["key"]: p["label"] for p in cfg["params"]}),
        )
        timeline = {**store.timeline(dataset_id, group or ""), "origin": "simulated", "run": stream.run_id}
    else:
        timeline = _stored_events([{**s, "param": param} for s in signals], trace, generated_at)
    labels = {p["key"]: p["label"] for p in cfg["params"]}
    for event in timeline["events"]:
        event["param_label"] = labels.get(event["param"], event["param"])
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
        "generated_at": generated_at,
        "trace": trace,
        "timeline": timeline,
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


app.include_router(lab_router)


@app.get("/lab", include_in_schema=False)
@app.get("/lab/", include_in_schema=False)
def lab_page():
    export = WEB_DIR / "lab.html"
    if not export.is_file():
        raise HTTPException(503, "Build the frontend to open the diagnostics lab.")
    return FileResponse(export)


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
