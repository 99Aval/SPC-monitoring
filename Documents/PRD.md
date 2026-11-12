# Product Requirements Document — SolarSPC-ML Prototype

| Field | Value |
| --- | --- |
| Project | SolarSPC-ML: Statistical Process Control using Machine Learning for Solar PV Manufacturing |
| Team | Team Nova, RVCE, V Semester EL (SDG-9) |
| Document owner | Aaditya Anand Bhaduriya (1RV24CS003) |
| Version | 1.0 — prototype scope |
| Status | Implemented prototype; pending plant-data validation |
| Related files | `Documents/synopsis.pdf`, `Documents/EMMVEE_Solar_Cell_Manufacturing_Detailed_Report.pdf`, `Documents/Solar Cell Process Optimization Report.pdf` |

## 1. Problem

Solar PV lines generate dense multi-variable telemetry every shift, but traditional SPC is
reactive: engineers read charts manually, drift is noticed late, and correlated variables are hard
to interpret in real time. The result is delayed defect detection, unnecessary scrap, and slow
corrective action. The synopsis targets automated monitoring (>80% of checks), tighter variation,
predictive drift detection, and higher yield.

## 2. Goal of this prototype

Demonstrate the full data-to-decision loop on real, local data:

1. Read process data from `Datasets/`.
2. Compute the SPC charts named in the project documents.
3. Produce a short-term drift forecast and a defect-risk score.
4. Explain which parameters drive the risk and what to check.
5. Present everything in a web dashboard, packaged and run with Docker.

### Non-goals (v1)

- No production-grade model tuning, no deep learning, no automated machine control.
- No claim that the numbers reflect EMMVEE's real process; the reports explicitly mark several
  figures as visit observations or targets.
- No ERP/SAP, MES, OPC-UA, PLC or live sensor integration yet.
- No user accounts, authentication, database or historical persistence.

## 3. Users

| User | Need |
| --- | --- |
| Process engineer (primary) | Spot drift and defects early; know which parameter to check. |
| Shift operator | A single health/risk status and clear alerts. |
| Project guide / evaluator | See that every chart in the synopsis is implemented and driven by real data. |
| Team developers | A small, testable codebase to extend for the final submission. |

## 4. Scope and data sources

| Dataset | Rows | Role in prototype | Status |
| --- | --- | --- | --- |
| `variation,depositon ,rotation/semiconductor_quality_control.csv` | 4,219 | Primary line data: temperature, gas flow, RF power, vacuum, vibration, particles; `Defect` outcome; `Tool_Type` grouping | Used |
| `deposition and machine condition dataset/.../dataset_1.csv` | 11,800 | Roll-to-roll printed-PV machine conditions; `outlier` flag as defect proxy | Used |
| `machines dataset/efort robot cell handling/dataset_02052023.xlsx` | 7,410 × 35 | Robot cell handling telemetry | Deferred: no header row, unstable schema; needs plant column mapping |
| `diffusion , vtp water dataset/D1.zip`, `D2.zip` | ~160 MB | Diffusion / VTP process features and `target` | Deferred: large archive; extract, map `MaterialID`/`StepID`, add as a third dataset |
| `ir images 99 bucket dataset/...` | 16 images | IR/EL wafer inspection imagery | Deferred: out of scope for an SPC chart prototype; future vision module |

Only the two CSV sources above are loaded by the app. No dataset is modified; the mount is read-only.

## 5. Functional requirements

### FR-1 Dataset and filter selection
- List available datasets with name, row count, source path and outcome label.
- Select monitored parameter (6 per dataset), group/tool (cell-line only), window
  (last 600 / 1,200 / 2,000 / 5,000 / all rows) and X̄-R subgroup size (2–10).
- Recompute the whole view on any change.

### FR-2 Control charts
Show all chart families mentioned in the synopsis and EMMVEE report:

| Chart | Monitored statistic | Limits |
| --- | --- | --- |
| X̄ chart | Consecutive subgroup means (n = 2–10) | X̿ ± A₂·R̄ |
| R chart | Subgroup ranges | D₃·R̄, D₄·R̄ |
| I chart | Individual measurements | x̄ ± 3·(MR̄/1.128) |
| MR chart | Moving ranges (n = 2) | 0, 3.267·MR̄ |
| EWMA | Exponentially weighted mean, λ = 0.2 | x̄ ± 3·σ·√(λ/(2−λ)·(1−(1−λ)²ⁱ)) |
| CUSUM | Two-sided tabular CUSUM, k = 0.5, h = 5 | ±h |
| p chart | Defect/outlier proportion per 200 (cell) or 500 (roll-to-roll) records | p̄ ± 3·√(p̄(1−p̄)/nᵢ), clamped to [0,1] |

Every chart must plot the centre line, limits, and highlight out-of-control points. Each card
shows its current centre/limits as text.

### FR-3 Prediction
- Fit a logistic regression on the analysis window (75% chronological train, 25% test; no class
  re-weighting, so probabilities stay on the process baseline scale).
- Outcome: `Defect` (cell-line) or `outlier` (roll-to-roll).
- Report ROC-AUC, balanced accuracy and train/test counts.
- Score the latest 30 records and compare the mean risk with the window's baseline rate:
  Low < 1.25× baseline, Elevated < 2× baseline, High ≥ 2× baseline.
- Show a model-skill badge (weak < 0.6 ROC-AUC, moderate < 0.75, strong ≥ 0.75) and add an
  "illustrative only" note when skill is weak.
- Show the four largest standardised coefficients as drivers, with direction and latest-vs-mean value.
- Generate a plain-language recommendation that names the top driver and the subsystem to check.
- Always show the advisory disclaimer.

### FR-4 Trend forecast
- Least-squares fit over the window and a 20-record forward projection with a ±1.96σ residual band.
- Show slope as % of process mean per record.

### FR-5 Alerts and health
- Alerts for: EWMA out of control, CUSUM signal, last p-chart bin out of control, recent X̄
  excursions, predicted risk ≥ 33% (medium) / ≥ 50% (high), absolute trend ≥ 0.05%/record.
- Severity ordering: high, medium, low, ok; show an explicit "within control limits" state.
- Process health (0–100) combines defect rate and out-of-control share, with an extra −10 for a
  live EWMA or CUSUM signal. Labels: Excellent ≥85, Stable ≥70, Watch ≥50, Critical <50.
- Show a "rows analysed / rows available" distinction so truncated windows are visible.

### FR-6 Dashboard
- Single page, dark industrial theme, responsive at 1180 / 1000 / 860 / 680 px.
- Signal rail: process health with a score bar, plus defect rate, in-control share, predicted risk
  and rows analysed.
- Prediction panel and alerts panel side by side; no decorative KPI cards.
- All 8 charts grouped into three tabs (mean & drift, variation & quality, forecast) so only one
  chart family is on screen at a time; 2-column chart grid, full-width forecast chart.
- Loading, empty and error states; source path and disclaimers in the footer.
- Locally hosted IBM Plex Sans and Chart.js; no CDN or network access at runtime.

### FR-7 Packaging and management
- `Dockerfile` (Python 3.12 slim) + `docker compose up --build`, port 8000, healthcheck.
- Data mounted read-only at `/data` via `DATA_DIR`; image excludes data.
- Tests runnable inside the same image: `docker compose run --rm dashboard pytest -q`.
- README covers run, test, API and layout.

## 6. Architecture

```
Datasets/ (read-only mount)
      │
      ▼
datasets.py ── pandas load, type/date coercion, group + window filter
      │
      ├──► spc.py ── X̄-R, I-MR, EWMA, CUSUM, p-chart, trend forecast
      │
      └──► model.py ── scaler + logistic regression, metrics, drivers, recommendation
      │
      ▼
main.py (FastAPI) ── summary, health score, alerts, JSON
      │
      ▼
static/ (HTML + vanilla JS + Chart.js) ── 8 charts, KPIs, prediction, alerts
```

No database: each request recomputes from the in-memory cached CSV. The largest supported window
is 20,000 rows, so this stays responsive for the prototype.

## 7. API contract

| Method | Path | Returns |
| --- | --- | --- |
| GET | `/api/health` | `{status}` for Docker healthcheck |
| GET | `/api/datasets` | list of dataset metadata, row counts, params, groups, availability |
| GET | `/api/datasets/{id}/analyze?param&group&window&subgroup` | `dataset`, `filter`, `summary`, `charts` (8), `prediction`, `alerts` |
| GET | `/docs` | OpenAPI UI |

Errors: 404 unknown dataset, 400 invalid parameter, 422 too few complete rows, 503 missing file.

## 8. Acceptance criteria

1. `docker compose up --build` serves the dashboard on port 8000 with a healthy container.
2. Both datasets load, and switching dataset/parameter/group/window refreshes every chart.
3. All eight charts render with centre line, limits and out-of-control highlighting.
4. Prediction shows risk %, level, ROC-AUC, balanced accuracy, drivers and a recommendation; degrades
   gracefully when a window has one class or too few rows, and warns when model skill is weak.
5. Alerts reflect the current window; health score moves when the window changes.
6. `pytest -q` passes inside the image (13 SPC/API checks).
7. No dataset file is written to; the mount is read-only.
8. Disclaimers are visible; no unverified value is presented as measured plant performance.

## 9. Milestones

| Phase | Scope | Status |
| --- | --- | --- |
| P1 — Prototype (this PRD) | Two CSV sources, 8 charts, logistic risk, forecast, alerts, dashboard, Docker | Complete |
| P2 — Data expansion | Map EFORT XLSX columns; extract D1/D2; add dataset cards; IR image gallery | Next |
| P3 — Validation | Replace prototype model with RF/XGBoost/Isolation Forest; backtest against held-out plant data; calibrate thresholds with EMMVEE | Planned |
| P4 — Closed loop | Batch traceability, recommendation approval workflow, role-based access, audit log | Planned |

## 10. Risks and limitations

- **Unvalidated model.** AUC on synthetic/other-line data does not transfer to EMMVEE. Treat risk
  scores as demonstration only until P3.
- **Proxy outcome.** The roll-to-roll `outlier` flag is a stand-in, not a physical defect label.
- **CUSUM/EWMA on autocorrelated data.** Consecutive records may not be independent; limits can be
  optimistic. Use subgrouping and engineering review.
- **No time alignment across stages.** Cell-line rows are treated as one stream; real analysis
  needs batch/wafer join keys.
- **Chart contamination.** A large sustained shift inflates the estimated centre and limits, so
  limits should eventually be frozen from a known-good baseline period.
- **Performance.** Charts return all points in the window; 20,000 points × 5 chart families is the
  practical ceiling before downsampling is needed.
- **Unverified source notes.** "BIDC bar", rejection percentages, 95% light capture and thermal
  numbers remain items for EMMVEE confirmation, as listed in the detailed report.

## 11. Future work

- Train and compare Random Forest, XGBoost and Isolation Forest as named in the synopsis.
- Add batch-level traceability and a frozen-baseline limit configuration per tool.
- Add Cp/Cpk capability reporting and Western Electric/Nelson run rules.
- Integrate IR/EL images for automated crack classification.
- Move heavy computation to a scheduled job and persist results for historical dashboards.
- Add authentication and an operator acknowledgement/audit trail for recommendations.
