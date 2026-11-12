# SolarSPC-ML

Prototype dashboard for **Statistical Process Control + machine learning** on solar PV
manufacturing data. It reads the datasets in `Datasets/`, computes the SPC charts named in the
project synopsis, forecasts short-term drift, and scores defect risk with a small explainable model.

> Academic prototype. Not validated against EMMVEE production data.

## Run

```bash
docker compose up --build
```

Open <http://localhost:8000>. The `Datasets/` folder is mounted read-only at `/data`, so the
image stays small and data updates do not need a rebuild.

Stop with `docker compose down`.

The image builds the Next.js dashboard in a Node stage and FastAPI serves the static export.

Frontend development: run the API on port 8000, then `npm run dev` in `frontend/`. API calls are
proxied to `http://127.0.0.1:8000` (set `API_TARGET` to change it).

## Tests

```bash
docker compose run --rm dashboard pytest -q
```

## What it does

- **Datasets**: switch between the wafer process-line data and the roll-to-roll printed-PV data.
- **Filters**: monitored parameter, tool/group, analysis window (last N rows), X̄-R subgroup size.
- **SPC charts**: I-MR (individuals + moving range), X̄-R-S, EWMA, CUSUM, p-chart. All nine charts
  appear in an **All charts** view by default, with focused tabs for mean/drift, variation/quality
  and forecast.
- **Prediction**: logistic regression on the latest window (risk compared with the baseline rate),
  with ROC-AUC/balanced accuracy, model-skill badge, top risk drivers, a plain-language
  recommendation, and a 20-record trend forecast.
- **Alerts**: out-of-control EWMA/CUSUM, p-chart spikes, subgroup-mean excursions, high predicted risk,
  and fitted trend direction.
- **Health score**: combines defect rate and the share of in-control points across charts.

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | container/service health |
| `GET /api/datasets` | dataset catalogue and metadata |
| `GET /api/datasets/{id}/analyze?param=&group=&window=&subgroup=` | summary, all charts, prediction, alerts |
| `GET /` | dashboard (dark/light theme, presentation mode, full-screen charts, PNG/CSV export) |
| `GET /docs` | generated OpenAPI UI |

## Layout

```
app/
  main.py        FastAPI routes, health score, alerts
  spc.py         X̄-R-S, I-MR, EWMA, CUSUM, p-chart, trend math
  model.py       logistic-regression risk model + driver explanation
  datasets.py    dataset registry and loaders
frontend/        Next.js + Tailwind + ECharts dashboard (static export, served by FastAPI)
tests/           SPC unit tests + API smoke tests
Datasets/        input data (mounted, not baked into the image)
Documents/       synopsis, reports, PRD.md
```

## Data notes

- `cell-line` uses `semiconductor_quality_control.csv` (4,219 rows, `Defect` outcome, `Tool_Type` groups).
- `roll-to-roll` uses the printed-PV digital-twin `dataset_1.csv` (11,800 rows, `outlier` outcome).
- The EFORT robot XLSX has no header row and no stable schema, and the D1/D2 diffusion archives are
  160 MB; both are excluded from the prototype. See `Documents/PRD.md` for the plan.
