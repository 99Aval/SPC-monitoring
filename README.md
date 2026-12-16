# SolarSPC-ML

University demonstration of Statistical Process Control (SPC) and 20-record process forecasting. Read [ML.md](ML.md) for a presentation walkthrough, a worked early-warning example, model design and measured limitations.

## Run the dashboard

Run these commands in the repository root with Docker Desktop running.

```sh
docker compose up -d --build --wait
docker compose ps
```

Open [the dashboard](http://localhost:8000) or [the API reference](http://localhost:8000/docs). To stop the service, run `docker compose down`.

The multi-stage build uses Bun and Next.js to export the dashboard and uv to install locked Python dependencies. The final image runs FastAPI as a non-root user. Compose mounts `Datasets/` read-only at `/data`. Restart the service after replacing source files so cached frames and models reload.

## Demo

1. Choose **Cell process line** or **Roll-to-roll printed PV**. Stored mode reads the historical CSV for that line.
2. Select a parameter, tool where available, analysis window and subgroup size. All eight SPC charts and the forecast use the same snapshot.
3. Switch to **Simulated live**. The backend generates two readings per second after a 600-record warm-up. The first request for a model can take a few seconds.
4. Click **Simulate anomaly**. Watch **Forecast** and **Needs attention** as the parameter rises and recovers over 36 seconds. A warning depends on observed readings and can be missed. A forecast crossing describes possible process drift. Physical defects require separate inspection evidence.

Cell records use the semiconductor quality-control CSV and its defect flag. Printed PV uses `dataset_1.csv` and the outlier label as a quality proxy. No factory sensors are connected. The separate logistic regression panel estimates recent label risk.

## Local development

Use Python 3.12, uv, Bun and Node.js 22. Run the API from the repository root.

```sh
uv run --locked uvicorn app.main:app --port 8000
```

In another terminal run the frontend from `frontend/`.

```sh
bun install --frozen-lockfile
bun run dev
```

The dev proxy defaults to `http://127.0.0.1:8000`. Set `API_TARGET` to use another backend. To serve a static build locally, run `bun run build` in `frontend/` before starting FastAPI. The server uses `WEB_DIR` or the exported `frontend/out` directory and reads from `DATA_DIR` or the project datasets. Use one worker because simulated sessions live in memory.

## Verification

Run from the repository root. Test dependencies are installed locally by uv and excluded from the runtime image.

```sh
uv run --locked python -m pytest -q
uv run --locked python -m benchmarks
```

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Service health |
| `GET /api/datasets` | Line metadata, available parameters, tool groups and source row counts |
| `GET /api/datasets/{id}/analyze` | Stored analysis with optional param, group, window and subgroup filters |
| `POST /api/datasets/{id}/live` | Same filters plus a session UUID and optional inject=true query parameter |

Use `cell-line` or `roll-to-roll` as the line ID. Live responses include a sequence number and the parameter under simulation, if any. Returning to stored mode ends browser polling.
