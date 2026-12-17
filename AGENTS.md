# SolarSPC-ML

## Project boundaries

- Keep Datasets and Documents read-only. Never search, read or edit the user's temp folder. Use ignored agent_temp for scratch work and clean it up.
- Use Git. Leave commits and pushes to the user unless separately authorized. Add tests only when requested.
- Preserve the two production lines, the eight SPC charts, the 20-record forecast and the existing dashboard layout. Maintain a clear distinction between stored and simulated observations.
- Anchor the plotted forecast to the last observation. Preserve the live zoom span across updates. Follow new samples at the right edge and retain the selected history when panned back.
- Treat outputs as advisory. The cell CSV is a semiconductor proxy and printed PV uses an outlier flag. Plant deployment needs line-specific measurements, aligned inspection labels and independent validation.

## Runtime

- Use Python 3.12 with uv. Keep pyproject.toml and uv.lock synchronized. Docker uses uv sync --locked without dev dependencies.
- Use Bun inside frontend for scripts and keep bun.lock current. Run bun run build there to generate frontend/out, then uv run uvicorn app.main:app --port 8123 from the root. FastAPI selects its static directory at startup.
- Development uses bun run dev with API_TARGET defaulting to http://127.0.0.1:8000. Docker Compose serves the dashboard and API on port 8000 with read-only data.
- Use one backend worker for the in-memory simulation. Restarting clears sessions, dataset caches and trained models. The 12 most recently used browser, line and tool combinations retain separate streams.

## Data and forecasts

- Keep ML.md and TECHNICAL_REPORT.md accurate when the simulator, forecasting method or benchmark protocol changes. The demo uses proxies and simulated outcomes.

- app/datasets.py maps cell-line to the timestamp-sorted semiconductor CSV and roll-to-roll to printed dataset_1 in file order. Avoid joining independent sources by row number.
- GET /api/datasets/{id}/analyze reads stored data. POST /api/datasets/{id}/live takes a UUID session and the same filters. Only live requests accept inject=true. Both routes use the same analysis and SPC calculations.
- app/simulation.py starts with 600 synthetic records, advances two records per second and retains 20,000. It resamples feature rows with noise, applies persistence to printed PV and assumes 0.1% variation for constant setpoints. Live p-chart bins contain 25 records. A simulated excursion lasts 72 records. Scripted outcomes start at record 26 of the excursion.
- app/forecast.py uses 32 observed values and predicts 20 horizons directly. Chronological training, blending and calibration use disjoint target ranges. Stored models use source history for the selected tool. Live models learn from independent synthetic runs with varied excursions. Never pass the injection state, future observations or outcome flags into the forecast.
- Keep the historical fit, sensor-only forecast, stored logistic risk and live scenario risk distinct. Forecast warnings require four projections more than half a sigma past an Individuals limit with the latest observation still inside. Control limits are estimated from the window. The nominal 95% bands are empirical and coverage can vary.
- Run uv run python -m pytest -q and uv run python -m benchmarks. The benchmark reserves the final fifth for non-overlapping historical forecasts. Simulated lead times count records before scripted outcomes. Report misses and nominal warnings separately. These are simulation metrics, never evidence of actual plant defect detection.


## Presentation diagnostics lab

- Keep the existing dashboard separate from the lab at /lab. The lab contains only synthetic experiments. Thermal fault labels stay unavailable until reveal. Inspection labels can be read only by the policy that selected the unit for a test.
- Use docker compose -f compose.lab.yml up -d --build --wait for the lab on port 8010. The lab has its own image, network and state volume. Leave the original Compose service and its state alone.
