/* SolarSPC-ML dashboard — vanilla JS + Chart.js (vendored). */

const state = { datasets: [], dataset: null, data: null, charts: {}, seq: 0, view: "mean" };

const VIEWS = ["mean", "variation", "forecast"];

const $ = (id) => document.getElementById(id);
const COLORS = {
  teal: "#3ecf9a",
  blue: "#5b9dff",
  amber: "#e3a13c",
  red: "#e5645e",
  pink: "#b07cd6",
  green: "#4cc98a",
  tick: "#7d8899",
  grid: "rgba(148, 163, 184, 0.09)",
  legend: "#8d99ab",
  panel: "#151b25",
};

const fmt = (v, digits = 2) => {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "–";
  return Number(v).toLocaleString("en-IN", { maximumFractionDigits: digits });
};

const fmt0 = (v) => {
  if (v === null || v === undefined) return "–";
  return Number(v).toLocaleString("en-IN", { maximumFractionDigits: 0 });
};

const pct = (v, digits = 1) => (v === null || v === undefined ? "–" : `${fmt(v * 100, digits)}%`);
const clamp = (v) => Math.max(0, Math.min(100, v));
const cap = (text) => String(text || "").charAt(0).toUpperCase() + String(text || "").slice(1);

async function api(path) {
  const response = await fetch(path);
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const body = await response.json();
      if (body.detail) detail = body.detail;
    } catch (_) { /* non-JSON error */ }
    throw new Error(detail);
  }
  return response.json();
}

function showError(message) {
  const box = $("error");
  box.textContent = message;
  box.hidden = false;
}

function clearError() {
  $("error").hidden = true;
}

function setBusy(busy) {
  $("refresh").disabled = busy;
  $("progress").hidden = !busy;
  $("status").classList.toggle("busy", busy);
  document.body.setAttribute("aria-busy", String(busy));
  if (busy) $("status").textContent = "Computing…";
}

/* ---------------------------------------------------------------- bootstrap */

async function init() {
  setView("mean");
  try {
    state.datasets = await api("/api/datasets");
    const select = $("dataset");
    select.innerHTML = state.datasets
      .map((d) => `<option value="${d.id}"${d.available ? "" : " disabled"}>${d.name}</option>`)
      .join("");

    const first = state.datasets.find((d) => d.available) || state.datasets[0];
    select.value = first.id;
    select.addEventListener("change", () => setDataset(select.value));

    $("param").addEventListener("change", analyze);
    $("group").addEventListener("change", analyze);
    $("window").addEventListener("change", analyze);
    $("subgroup").addEventListener("change", analyze);
    $("refresh").addEventListener("click", analyze);

    document.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", () => setView(tab.dataset.view));
    });

    setDataset(first.id);
  } catch (error) {
    showError(`Could not load datasets: ${error.message}`);
  }
}

function setDataset(id) {
  state.dataset = state.datasets.find((d) => d.id === id);
  if (!state.dataset) return;

  $("param").innerHTML = state.dataset.params
    .map((p) => `<option value="${p.key}">${p.label}</option>`)
    .join("");
  $("param").value = state.dataset.default_param;

  const groupWrap = $("group-control");
  if (state.dataset.groups && state.dataset.groups_values.length) {
    groupWrap.hidden = false;
    $("group").innerHTML =
      `<option value="">All ${state.dataset.groups.label.toLowerCase()}s</option>` +
      state.dataset.groups_values
        .map((value) => `<option value="${value}">${value}</option>`)
        .join("");
    $("group").value = "";
  } else {
    groupWrap.hidden = true;
  }

  if (state.dataset.rows && state.dataset.rows > 8000) $("window").value = "5000";

  analyze();
}

function setView(view) {
  if (!VIEWS.includes(view)) return;
  state.view = view;

  document.querySelectorAll(".tab").forEach((tab) => {
    const active = tab.dataset.view === view;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".chart-card").forEach((card) => {
    card.hidden = card.dataset.view !== view;
  });

  if (state.data) renderCharts(state.data, view);
}

/* ----------------------------------------------------------------- analysis */

async function analyze() {
  if (!state.dataset) return;
  const seq = ++state.seq;
  const datasetId = state.dataset.id;
  const params = new URLSearchParams({
    param: $("param").value,
    window: $("window").value,
    subgroup: $("subgroup").value,
  });
  if (!$("group-control").hidden && $("group").value) {
    params.set("group", $("group").value);
  }

  clearError();
  setBusy(true);

  try {
    const data = await api(`/api/datasets/${datasetId}/analyze?${params.toString()}`);
    if (seq !== state.seq) return;
    render(data);
    $("status").textContent = `${fmt0(data.summary.rows)} rows · updated ${new Date().toLocaleTimeString()}`;
  } catch (error) {
    if (seq === state.seq) showError(`Analysis failed: ${error.message}`);
  } finally {
    if (seq === state.seq) setBusy(false);
  }
}

/* ------------------------------------------------------------------ render */

function render(data) {
  state.data = data;
  renderOverview(data);
  renderPrediction(data.prediction);
  renderAlerts(data.alerts);
  renderMeta(data);
  renderCharts(data, state.view);
}

function healthBadge(score, label) {
  if (score >= 85) return `<span class="badge badge-low">${label}</span>`;
  if (score >= 70) return `<span class="badge badge-neutral">${label}</span>`;
  if (score >= 50) return `<span class="badge badge-elevated">${label}</span>`;
  return `<span class="badge badge-high">${label}</span>`;
}

function renderOverview(data) {
  const s = data.summary;
  const p = data.prediction;

  const healthColor =
    s.health >= 85 ? COLORS.green : s.health >= 70 ? COLORS.teal : s.health >= 50 ? COLORS.amber : COLORS.red;
  const outShare = (1 - s.control_share) * 100;

  const riskColor = !p.available
    ? COLORS.tick
    : p.level === "High"
    ? COLORS.red
    : p.level === "Elevated"
    ? COLORS.amber
    : COLORS.green;
  const riskSub = p.available ? `${p.level} risk · ${pct(p.base_rate)} baseline` : "model unavailable";

  $("overview").innerHTML = `
    <div class="rail-health">
      <span class="rail-label">Process health</span>
      <div class="rail-value-row">
        <span class="rail-value" style="color:${healthColor}">${fmt(s.health, 1)}</span>
        <span class="rail-unit">/ 100</span>
        ${healthBadge(s.health, s.health_label)}
      </div>
      <div class="rail-bar"><span style="width:${clamp(s.health)}%;background:${healthColor}"></span></div>
      <span class="rail-sub">${fmt(outShare, 2)}% of chart points outside control limits</span>
    </div>
    <div class="rail-stat">
      <span class="rail-label">${cap(s.outcome)} rate</span>
      <span class="rail-stat-value">${fmt(s.defect_rate * 100, 2)}<small>%</small></span>
      <span class="rail-stat-sub">${fmt0(s.defects)} of ${fmt0(s.rows)} records</span>
    </div>
    <div class="rail-stat">
      <span class="rail-label">In control</span>
      <span class="rail-stat-value">${fmt(s.control_share * 100, 1)}<small>%</small></span>
      <span class="rail-stat-sub">across 7 chart families</span>
    </div>
    <div class="rail-stat">
      <span class="rail-label">Predicted risk</span>
      <span class="rail-stat-value" style="color:${riskColor}">${
        p.available ? `${fmt(p.risk_pct, 1)}<small>%</small>` : "–"
      }</span>
      <span class="rail-stat-sub">${riskSub}</span>
    </div>
    <div class="rail-stat">
      <span class="rail-label">Rows analysed</span>
      <span class="rail-stat-value">${fmt0(s.rows)}</span>
      <span class="rail-stat-sub">${fmt0(s.rows_available)} available · ${s.group}</span>
    </div>`;
}

function renderPrediction(p) {
  const panel = $("prediction");
  if (!p.available) {
    panel.innerHTML = `<div class="panel-head"><h2>Defect risk</h2></div>
      <p class="empty">${p.reason || "Not enough data in this window to fit the model."}</p>`;
    return;
  }

  const level = p.level.toLowerCase();
  const color = level === "high" ? COLORS.red : level === "elevated" ? COLORS.amber : COLORS.green;
  const maxImpact = Math.max(...p.drivers.map((d) => d.impact), 0.0001);
  const meterPct = clamp((p.risk / Math.max(p.base_rate * 2, 0.02)) * 100);

  panel.innerHTML = `
    <div class="panel-head">
      <h2>${cap(p.outcome)} risk</h2>
      <span class="badge badge-${level}">${p.level}</span>
    </div>
    <div class="risk-row">
      <span class="risk-value" style="color:${color}">${fmt(p.risk_pct, 1)}<span>%</span></span>
      <span class="risk-meta">vs <b>${pct(p.base_rate)}</b> baseline · <b>${p.skill}</b> model skill</span>
    </div>
    <div class="meter"><span style="width:${meterPct}%;background:${color}"></span></div>
    <div class="model-grid">
      <div class="model-cell">
        <span class="model-key">ROC-AUC</span>
        <span class="model-value">${p.metrics.roc_auc ?? "n/a"}</span>
      </div>
      <div class="model-cell">
        <span class="model-key">Balanced acc</span>
        <span class="model-value">${p.metrics.balanced_accuracy !== null ? pct(p.metrics.balanced_accuracy) : "n/a"}</span>
      </div>
      <div class="model-cell">
        <span class="model-key">Baseline</span>
        <span class="model-value">${pct(p.base_rate)}</span>
      </div>
      <div class="model-cell">
        <span class="model-key">Test rows</span>
        <span class="model-value">${fmt0(p.metrics.test)}</span>
      </div>
    </div>
    <div class="subsection">
      <h3>Top drivers</h3>
      <div class="driver-list">
        ${p.drivers
          .map(
            (d) => `<div class="driver-row">
              <span class="driver-name" title="${d.feature}">${d.feature.replaceAll("_", " ")}</span>
              <span class="driver-bar"><i style="width:${(d.impact / maxImpact) * 100}%"></i></span>
              <span class="driver-dir">${d.direction === "increases" ? "raises risk" : "lowers risk"}</span>
            </div>`
          )
          .join("")}
      </div>
    </div>
    <p class="action">${p.recommendation}</p>
    <p class="note">${p.note}</p>`;
}

function renderAlerts(alerts) {
  $("alerts").innerHTML = `
    <div class="panel-head">
      <h2>Alerts</h2>
      <span class="alert-count">${alerts.length} signal${alerts.length === 1 ? "" : "s"}</span>
    </div>
    <ul class="alert-list">
      ${alerts
        .map(
          (a) => `<li class="alert-row" data-sev="${a.severity}">
            <span class="dot"></span>
            <div><strong>${a.title}</strong><p>${a.detail}</p></div>
          </li>`
        )
        .join("")}
    </ul>`;
}

function renderMeta(data) {
  const s = data.summary;
  const group = s.group !== "All" ? ` · ${s.group}` : "";
  $("chart-context").textContent = `${s.param.label} · ${data.dataset.name} · last ${fmt0(s.rows)} rows${group}`;
  $("source").textContent = `Source: ${data.dataset.source}`;
}

/* ------------------------------------------------------------------ charts */

function baseOptions(yLabel) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 200 },
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: {
        labels: { color: COLORS.legend, boxWidth: 8, boxHeight: 8, font: { size: 10 }, usePointStyle: true },
      },
      tooltip: {
        backgroundColor: COLORS.panel,
        borderColor: COLORS.grid,
        borderWidth: 1,
        titleColor: "#e7ecf3",
        bodyColor: "#c3ccd9",
        padding: 10,
      },
    },
    scales: {
      x: {
        ticks: { color: COLORS.tick, maxTicksLimit: 8, maxRotation: 0, font: { size: 10 } },
        grid: { color: COLORS.grid },
        border: { color: COLORS.grid },
      },
      y: {
        title: { display: Boolean(yLabel), text: yLabel, color: COLORS.tick, font: { size: 10 } },
        ticks: { color: COLORS.tick, font: { size: 10 } },
        grid: { color: COLORS.grid },
        border: { color: COLORS.grid },
      },
    },
  };
}

function line(label, data, color, options = {}) {
  return {
    label,
    data,
    borderColor: color,
    backgroundColor: color,
    borderWidth: options.width ?? 1.6,
    borderDash: options.dash ? [5, 4] : [],
    pointRadius: options.pointRadius ?? 0,
    pointHoverRadius: 3,
    pointBackgroundColor: options.pointColor ?? color,
    tension: 0.15,
    spanGaps: false,
  };
}

function flat(value, length) {
  return Array.from({ length }, () => value);
}

function draw(id, config) {
  const canvas = $(id);
  if (!canvas) return;
  if (state.charts[id]) state.charts[id].destroy();
  state.charts[id] = new Chart(canvas, config);
}

function renderCharts(data, view) {
  const unit = data.filter.unit && data.filter.unit !== "a.u." ? ` (${data.filter.unit})` : "";
  const yLabel = `${data.filter.param_label}${unit}`;
  const c = data.charts;

  if (view === "mean") {
    /* I chart */
    {
      const chart = c.individuals;
      const labels = chart.points.map((p) => p.i);
      const values = chart.points.map((p) => p.value);
      draw("chart-ind", {
        type: "line",
        data: {
          labels,
          datasets: [
            line("Individual value", values, COLORS.teal, {
              pointRadius: chart.points.map((p) => (p.ooc ? 3 : 0)),
              pointColor: chart.points.map((p) => (p.ooc ? COLORS.red : COLORS.teal)),
            }),
            line("UCL", flat(chart.ucl, values.length), COLORS.red, { dash: true, width: 1 }),
            line("LCL", flat(chart.lcl, values.length), COLORS.red, { dash: true, width: 1 }),
            line("Centre", flat(chart.center, values.length), COLORS.blue, { dash: true, width: 1 }),
          ],
        },
        options: baseOptions(yLabel),
      });
      $("tag-ind").textContent = `centre ${fmt(chart.center)} · UCL ${fmt(chart.ucl)} · LCL ${fmt(chart.lcl)}`;
    }

    /* X-bar */
    {
      const chart = c.xbar;
      const labels = chart.points.map((p) => p.i);
      const values = chart.points.map((p) => p.value);
      draw("chart-xbar", {
        type: "line",
        data: {
          labels,
          datasets: [
            line("Subgroup mean", values, COLORS.teal, {
              pointRadius: chart.points.map((p) => (p.ooc ? 3 : 0)),
              pointColor: chart.points.map((p) => (p.ooc ? COLORS.red : COLORS.teal)),
            }),
            line("UCL", flat(chart.ucl, values.length), COLORS.red, { dash: true, width: 1 }),
            line("LCL", flat(chart.lcl, values.length), COLORS.red, { dash: true, width: 1 }),
            line("Centre", flat(chart.center, values.length), COLORS.blue, { dash: true, width: 1 }),
          ],
        },
        options: baseOptions(yLabel),
      });
      $("tag-xbar").textContent = `n=${chart.subgroup} · centre ${fmt(chart.center)} · UCL ${fmt(chart.ucl)} · LCL ${fmt(chart.lcl)}`;
    }

    /* EWMA */
    {
      const chart = c.ewma;
      const labels = chart.points.map((p) => p.i);
      const values = chart.points.map((p) => p.value);
      draw("chart-ewma", {
        type: "line",
        data: {
          labels,
          datasets: [
            line("EWMA", values, COLORS.teal, {
              pointRadius: chart.points.map((p) => (p.ooc ? 3 : 0)),
              pointColor: chart.points.map((p) => (p.ooc ? COLORS.red : COLORS.teal)),
            }),
            line("UCL", chart.points.map((p) => p.ucl), COLORS.red, { dash: true, width: 1 }),
            line("LCL", chart.points.map((p) => p.lcl), COLORS.red, { dash: true, width: 1 }),
            line("Centre", flat(chart.center, values.length), COLORS.blue, { dash: true, width: 1 }),
          ],
        },
        options: baseOptions(yLabel),
      });
      $("tag-ewma").textContent = `λ=${chart.lambda} · centre ${fmt(chart.center)}`;
    }

    /* CUSUM */
    {
      const chart = c.cusum;
      const labels = chart.points.map((p) => p.i);
      draw("chart-cusum", {
        type: "line",
        data: {
          labels,
          datasets: [
            line("C+", chart.points.map((p) => p.cplus), COLORS.blue, { width: 1.8 }),
            line("C−", chart.points.map((p) => p.cminus), COLORS.pink, { width: 1.8 }),
            line("h", flat(chart.h, labels.length), COLORS.red, { dash: true, width: 1 }),
            line("−h", flat(-chart.h, labels.length), COLORS.red, { dash: true, width: 1 }),
          ],
        },
        options: baseOptions("cumulative deviation"),
      });
      $("tag-cusum").textContent = `k=${chart.k} · h=${chart.h}`;
    }
  }

  if (view === "variation") {
    /* MR chart */
    {
      const chart = c.moving_range;
      const labels = chart.points.map((p) => p.i);
      const values = chart.points.map((p) => p.value);
      draw("chart-mr", {
        type: "line",
        data: {
          labels,
          datasets: [
            line("Moving range", values, COLORS.blue, {
              pointRadius: chart.points.map((p) => (p.ooc ? 3 : 0)),
              pointColor: chart.points.map((p) => (p.ooc ? COLORS.red : COLORS.blue)),
            }),
            line("UCL", flat(chart.ucl, values.length), COLORS.red, { dash: true, width: 1 }),
            line("Centre", flat(chart.center, values.length), COLORS.teal, { dash: true, width: 1 }),
          ],
        },
        options: baseOptions(yLabel),
      });
      $("tag-mr").textContent = `centre ${fmt(chart.center)} · UCL ${fmt(chart.ucl)}`;
    }

    /* R chart */
    {
      const chart = c.r;
      const labels = chart.points.map((p) => p.i);
      const values = chart.points.map((p) => p.value);
      draw("chart-r", {
        type: "line",
        data: {
          labels,
          datasets: [
            line("Subgroup range", values, COLORS.amber, {
              pointRadius: chart.points.map((p) => (p.ooc ? 3 : 0)),
              pointColor: chart.points.map((p) => (p.ooc ? COLORS.red : COLORS.amber)),
            }),
            line("UCL", flat(chart.ucl, values.length), COLORS.red, { dash: true, width: 1 }),
            line("LCL", flat(chart.lcl, values.length), COLORS.red, { dash: true, width: 1 }),
            line("Centre", flat(chart.center, values.length), COLORS.blue, { dash: true, width: 1 }),
          ],
        },
        options: baseOptions(yLabel),
      });
      $("tag-r").textContent = `n=${chart.subgroup} · centre ${fmt(chart.center)} · UCL ${fmt(chart.ucl)}`;
    }

    /* p chart */
    {
      const chart = c.pchart;
      const labels = chart.points.map((p) => p.label);
      const values = chart.points.map((p) => p.p * 100);
      draw("chart-p", {
        type: "line",
        data: {
          labels,
          datasets: [
            line("Defective %", values, COLORS.amber, {
              pointRadius: chart.points.map((p) => (p.ooc ? 3.5 : 2)),
              pointColor: chart.points.map((p) => (p.ooc ? COLORS.red : COLORS.amber)),
              width: 1.8,
            }),
            line("UCL", chart.points.map((p) => p.ucl * 100), COLORS.red, { dash: true, width: 1 }),
            line("LCL", chart.points.map((p) => p.lcl * 100), COLORS.red, { dash: true, width: 1 }),
            line("Centre", flat(chart.center * 100, labels.length), COLORS.blue, { dash: true, width: 1 }),
          ],
        },
        options: baseOptions("% defective"),
      });
      $("tag-p").textContent = `${chart.points.length} bins of ${chart.bin_size} · p̄ ${fmt(chart.center * 100)}%`;
    }
  }

  if (view === "forecast") {
    const chart = c.trend;
    const history = chart.points.length;
    const future = chart.forecast.length;
    const labels = Array.from({ length: history }, (_, i) => i + 1).concat(
      chart.forecast.map((f) => f.i + 1)
    );
    const pad = Array(future).fill(null);
    const lead = Array(history).fill(null);
    draw("chart-trend", {
      type: "line",
      data: {
        labels,
        datasets: [
          line("Observed", chart.points.map((p) => p.value).concat(pad), COLORS.teal, { width: 1.2 }),
          line("Fitted trend", chart.points.map((p) => p.fit).concat(pad), COLORS.blue, { dash: true, width: 1.4 }),
          line("Forecast", lead.concat(chart.forecast.map((f) => f.value)), COLORS.amber, { width: 2 }),
          line("Forecast upper", lead.concat(chart.forecast.map((f) => f.ucl)), COLORS.amber, { dash: true, width: 1 }),
          line("Forecast lower", lead.concat(chart.forecast.map((f) => f.lcl)), COLORS.amber, { dash: true, width: 1 }),
        ],
      },
      options: baseOptions(yLabel),
    });
    $("tag-trend").textContent = `slope ${chart.slope_pct >= 0 ? "+" : ""}${fmt(chart.slope_pct, 3)}%/record · ${future}-record horizon`;
  }
}

init();
