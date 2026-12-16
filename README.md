# SolarSPC-ML

University demonstration of Statistical Process Control (SPC) and 20-record process forecasting. Read [ML.md](ML.md) for the presentation walkthrough and early-warning example. See the [technical report](TECHNICAL_REPORT.md) for the control limits, health score, risk formulas and verification scope.

## Quick start with Docker

Start Docker Desktop or Docker Engine with Docker Compose installed. Docker builds both the dashboard and API, so you can skip the local Python and Node.js setup.

If you need a fresh copy, clone the repository first.

```sh
git clone https://github.com/99Aval/SPC-monitoring.git
cd SPC-monitoring
```

From the folder containing `docker-compose.yml` and `Datasets/`, run this command to build the image, start the service in the background and wait for it to pass its health check.

```sh
docker compose up -d --build --wait
```

Open **[http://localhost:8000](http://localhost:8000)** for the dashboard or [http://localhost:8000/docs](http://localhost:8000/docs) for the API reference.

| Task | Command |
| --- | --- |
| Check that the dashboard is healthy | `docker compose ps` |
| Follow the server logs | `docker compose logs -f dashboard` |
| Stop and remove the container | `docker compose down` |

### Run with Docker directly

If you prefer to run without Compose, use these commands from the repository root in PowerShell or Bash. Stop any existing dashboard first so port 8000 is free.

```sh
docker build -t solarspc-ml:0.3.0 .
docker run --rm -p 8000:8000 --mount "type=bind,source=$PWD/Datasets,target=/data,readonly" solarspc-ml:0.3.0
```

This runs in the foreground. Press Ctrl+C to stop it. The dataset files remain on your computer.

The multi-stage build uses Bun and Next.js to export the dashboard and uv to install locked Python dependencies. The final image runs FastAPI as a non-root user. Compose mounts `Datasets/` read-only at `/data`. Restart the service after replacing source files so cached frames and models reload.

## Demo

1. Choose **Cell process line** or **Roll-to-roll printed PV**. Stored mode reads the historical CSV for that line.
2. Select a parameter, tool where available, analysis window and subgroup size. All eight SPC charts and the forecast use the same snapshot.
3. Switch to **Simulated live**. The backend generates two readings per second after a 600-record warm-up. The first request for a model can take a few seconds.
4. Click **Simulate anomaly**. Watch **Forecast** and **Needs attention** as the parameter rises and recovers over 36 seconds. A warning depends on observed readings and can be missed. A forecast crossing describes possible process drift. Physical defects require separate inspection evidence.

Cell records use the semiconductor quality-control CSV and its defect flag. Printed PV uses `dataset_1.csv` and the outlier label as a quality proxy. No factory sensors are connected. The separate risk panel estimates recent label risk in stored mode and reports expected scenario outcomes over the next 30 records in live mode.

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

## Anomaly history

The **Anomaly timeline** lists control-chart episodes, forecast warnings, scenario risk and injected excursions with timestamps and record ids. Simulated detections are saved to SQLite in `state/solarspc.sqlite3` (`STATE_DIR`, a named volume in Docker), so they survive a page refresh and a server restart. The browser also remembers the live stream and chart tab. Stored-data episodes are recomputed from the CSV for the selected window. Every chart shows its time and record range, tooltips show the timestamp and record id, and PNG and CSV exports include them. Printed PV has no timestamps in the CSV, so stored records are identified by CSV row.

