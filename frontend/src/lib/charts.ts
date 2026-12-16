import type { EChartsOption } from "echarts";
import type { Palette } from "@/components/theme";
import type { Analysis, ChartKind } from "./types";
import { num, pct, signed, unitSuffix } from "./format";
import { stamper, type Stamper } from "./stamps";

export interface BuildOptions {
  p: Palette;
  zoom?: boolean;
  hero?: boolean;
  animate?: boolean;
}

export interface ChartSpec {
  kind: ChartKind;
  title: string;
  watches: string;
  formula: string;
  read: string;
}

export const CHARTS: Record<ChartKind, ChartSpec> = {
  individuals: {
    kind: "individuals",
    title: "Individuals (I)",
    watches: "Every record of the monitored parameter against ±3σ limits.",
    formula: "x̄ ± 3σ̂, with σ̂ = MR̄ / 1.128 or overall s when ρ₁ > 0.8",
    read: "A single point outside the band is a special-cause signal. Look for the record and the shift it came from.",
  },
  moving_range: {
    kind: "moving_range",
    title: "Moving range (MR)",
    watches: "Record-to-record jumps, the short-term noise of the process.",
    formula: "UCL = 3.267 · MR̄, LCL = 0",
    read: "Spikes mean a sudden step between consecutive records, often a tool change, recipe switch or sensor glitch.",
  },
  xbar: {
    kind: "xbar",
    title: "Subgroup means (X̄)",
    watches: "Means of consecutive subgroups, sensitive to shifts in the process centre.",
    formula: "X̿ ± A₂ · R̄, or X̿ ± 3s · √(c/n) with the AR(1) factor c when ρ₁ > 0.8",
    read: "Points outside limits mean the process centre has moved. Several in a row on one side point to sustained drift.",
  },
  r: {
    kind: "r",
    title: "Subgroup range (R)",
    watches: "Spread inside each subgroup, the within-batch variation.",
    formula: "LCL = D₃ · R̄, UCL = D₄ · R̄",
    read: "A rising range means the process is getting less consistent even when the mean looks fine.",
  },
  s: {
    kind: "s",
    title: "Subgroup sigma (S)",
    watches: "Standard deviation inside each subgroup, the S-chart counterpart to R.",
    formula: "LCL = B₃ · S̄, UCL = B₄ · S̄",
    read: "Rising sigma means within-batch spread is growing even when the subgroup means look stable.",
  },
  ewma: {
    kind: "ewma",
    title: "EWMA",
    watches: "Exponentially weighted mean, λ = 0.2. Detects small sustained shifts early.",
    formula: "x̄ ± 3σ · √(f · λ/(2−λ) · (1−(1−λ)²ⁱ)), f = (1+(1−λ)ρ₁)/(1−(1−λ)ρ₁) when ρ₁ > 0.8, else 1",
    read: "Crossing a limit means a small, persistent shift has built up. Its timing depends on the observed series.",
  },
  cusum: {
    kind: "cusum",
    title: "CUSUM",
    watches: "Two-sided tabular CUSUM on standardised values, k = 0.5, h = 5.",
    formula: "C⁺ = max(0, C⁺ + z − k), C⁻ = max(0, C⁻ − z − k), z scaled by the long-run σ√((1+ρ₁)/(1−ρ₁)) when ρ₁ > 0.8",
    read: "C⁺ above h means the process runs high; C⁻ below −h means it runs low. Both plotted series use standardised units.",
  },
  pchart: {
    kind: "pchart",
    title: "Defective proportion (p)",
    watches: "Share of defective records per bin against binomial limits.",
    formula: "p̄ ± 3 · √(p̄(1−p̄) / nᵢ), clipped to [0, 1]",
    read: "A bin above the UCL exceeds the estimated upper control limit. Match its time window with shift and maintenance logs.",
  },
  trend: {
    kind: "trend",
    title: "Trend and 20-record forecast",
    watches: "Linear fit over the window and a 20-record forecast with a nominal 95% error band.",
    formula: "Ensemble ± horizon-specific calibration error. For constant or short histories, linear projection ± 1.96 residual standard deviations.",
    read: "The fitted slope describes the observed window. The yellow line estimates future readings.",
  },
};

/* ------------------------------------------------------------- helpers */

type Series = NonNullable<EChartsOption["series"]> extends (infer S)[] | infer S ? S : never;

function compact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 10000) return `${num(value / 1000, 1)}k`;
  if (abs >= 100) return num(value, 0);
  if (abs >= 10) return num(value, 1);
  if (abs >= 0.1 || abs === 0) return num(value, 2);
  return num(value, 4);
}

function base(o: BuildOptions, categories: (string | number)[], legend: string[], digits: number, st: Stamper): EChartsOption {
  const { p } = o;
  const axisText = { color: p.muted, fontFamily: "inherit", fontSize: o.hero ? 12 : 11 };
  return {
    animation: o.animate ?? false,
    animationDuration: 900,
    animationEasing: "cubicOut",
    textStyle: { fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif" },
    aria: { enabled: true },
    grid: {
      left: 8,
      right: o.hero ? 64 : 56,
      top: legend.length ? 34 : 14,
      bottom: o.zoom ? 58 : 6,
      containLabel: true,
    },
    legend: legend.length
      ? {
          data: legend,
          top: 0,
          right: 0,
          icon: "roundRect",
          itemWidth: 12,
          itemHeight: 3,
          itemGap: 16,
          textStyle: { color: p.muted, fontSize: 11 },
          inactiveColor: p.lineStrong,
        }
      : undefined,
    tooltip: {
      trigger: "axis",
      confine: true,
      backgroundColor: p.surface,
      borderColor: p.lineStrong,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: p.ink, fontSize: 12 },
      extraCssText: "box-shadow: 0 8px 28px rgba(0,0,0,.25); border-radius: 8px;",
      axisPointer: { type: "line", lineStyle: { color: p.lineStrong, width: 1 } },
      formatter: (raw: unknown) => {
        const items = (Array.isArray(raw) ? raw : [raw]) as {
          seriesName: string;
          dataIndex: number;
          color: string;
          value: unknown;
        }[];
        const rows = items
          .filter((it) => !it.seriesName.startsWith("_"))
          .map((it) => {
            const v = Array.isArray(it.value) ? it.value[1] : it.value;
            if (v === null || v === undefined || v === "-") return "";
            const shown = Number(v);
            return `<div style="display:flex;gap:16px;justify-content:space-between"><span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${it.color};margin-right:6px"></span>${it.seriesName}</span><b style="font-variant-numeric:tabular-nums">${num(shown, digits)}</b></div>`;
          })
          .filter(Boolean)
          .join("");
        const [when, ...rest] = items.length ? st.lines(items[0].dataIndex) : [""];
        const head = `<div style="margin-bottom:4px"><b style="font-variant-numeric:tabular-nums">${when}</b>${rest.map((l) => `<div style="color:${p.muted};font-size:11px">${l}</div>`).join("")}</div>`;
        return `${head}${rows}`;
      },
    },
    xAxis: {
      type: "category",
      data: categories,
      boundaryGap: false,
      axisLine: { lineStyle: { color: p.line } },
      axisTick: { show: false },
      axisLabel: { ...axisText, hideOverlap: true, formatter: (_: string, index: number) => st.axis(index) },
      splitLine: { show: false },
    },
    yAxis: {
      type: "value",
      scale: true,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { ...axisText, formatter: (v: number) => compact(v) },
      splitLine: { lineStyle: { color: p.line, type: [2, 4] } },
    },
    dataZoom: o.zoom
      ? [
          { type: "inside", throttle: 40 },
          {
            type: "slider",
            height: 28,
            bottom: 8,
            borderColor: p.line,
            backgroundColor: p.surface2,
            fillerColor: p.band,
            dataBackground: { lineStyle: { color: p.lineStrong }, areaStyle: { color: p.line } },
            selectedDataBackground: { lineStyle: { color: p.series }, areaStyle: { color: p.band } },
            handleStyle: { color: p.surface, borderColor: p.limit },
            moveHandleStyle: { color: p.lineStrong },
            textStyle: { color: p.muted, fontSize: 11 },
            labelFormatter: (value: number | string, text: string) => {
              const at = Math.round(Number(value));
              return Number.isFinite(at) ? st.axis(at) : text;
            },
            brushSelect: false,
          },
        ]
      : undefined,
  };
}

function lineSeries(name: string, data: (number | null)[] | number[][], color: string, extra: Record<string, unknown> = {}): Series {
  return {
    type: "line",
    name,
    data,
    showSymbol: false,
    symbol: "circle",
    symbolSize: 5,
    sampling: "lttb",
    itemStyle: { color },
    emphasis: { disabled: true },
    z: 3,
    ...extra,
    lineStyle: { color, width: 1.4, ...((extra.lineStyle as object) ?? {}) },
  } as Series;
}

/** Out-of-control markers. When most points are out, markers would bury the line, so they shrink. */
function oocSeries(points: [number, number][], p: Palette, size = 6, total = 0): Series[] {
  const dense = total > 0 && points.length > Math.max(150, total * 0.1);
  // Red overlay segments wherever consecutive records are out of control.
  const overlay: (number | null)[] = Array(total).fill(null);
  points.forEach(([i, v]) => (overlay[i] = v));
  const line = lineSeries("_ooc", overlay, p.ooc, { lineStyle: { color: p.ooc, width: 1.6 }, z: 4, tooltip: { show: false } });
  return [line, {
    type: "scatter",
    name: "Outside limits",
    data: dense ? [] : points,
    symbolSize: size,
    large: true,
    itemStyle: { color: p.ooc, borderColor: p.surface, borderWidth: 1.5 },
    emphasis: { disabled: true },
    z: 5,
    tooltip: { show: false },
  } as Series];
}

function limitMarks(p: Palette, limits: { name: string; value: number; center?: boolean }[], digits = 3) {
  return {
    silent: true,
    symbol: "none",
    animation: false,
    data: limits.map((l) => ({
      name: l.name,
      yAxis: l.value,
      lineStyle: {
        color: l.center ? p.center : p.limit,
        type: l.center ? "solid" : [5, 4],
        width: 1,
      },
      // Upper limits label above their line, lower below, centre at the end, so close limits never collide.
      label: {
        show: true,
        position: l.center ? "end" : /^(UCL|\+h)/.test(l.name) ? "insideEndTop" : "insideEndBottom",
        distance: l.center ? 6 : 3,
        color: l.center ? p.muted : p.ink2,
        fontSize: 11,
        formatter: l.center ? `${l.name}\n${num(l.value, digits)}` : `${l.name} ${num(l.value, digits)}`,
        lineHeight: 14,
      },
    })),
  };
}

function bandArea(p: Palette, low: number, high: number) {
  return {
    silent: true,
    itemStyle: { color: p.band },
    data: [[{ yAxis: low }, { yAxis: high }]],
  };
}

/** Varying limits drawn as a shaded band: invisible lower base + stacked span. */
function varyingBand(p: Palette, lower: number[], upper: number[], stack: string): Series[] {
  return [
    lineSeries("_lower", lower, p.limit, {
      stack,
      stackStrategy: "all",
      lineStyle: { color: p.limit, width: 1, type: [5, 4] },
      sampling: undefined,
      z: 1,
    }),
    lineSeries(
      "_span",
      upper.map((u, i) => +(u - lower[i]).toFixed(6)),
      p.limit,
      {
        stack,
        stackStrategy: "all",
        lineStyle: { width: 0, opacity: 0 },
        areaStyle: { color: p.band, opacity: 1 },
        sampling: undefined,
        z: 1,
      },
    ),
    lineSeries("_upper", upper, p.limit, {
      lineStyle: { color: p.limit, width: 1, type: [5, 4] },
      sampling: undefined,
      z: 1,
    }),
  ];
}

/** [index, value, outOfControl] rows so a visualMap can colour the line itself. */
// Note: series using this data must not set `sampling`, LTTB drops the flag dimension.
function flagged(values: number[], flags: boolean[]): [number, number, number][] {
  return values.map((v, i) => [i, v, flags[i] ? 1 : 0]);
}

function oocMaps(p: Palette, targets: { index: number; color: string }[]) {
  return targets.map((t) => ({
    type: "piecewise" as const,
    show: false,
    dimension: 2,
    seriesIndex: t.index,
    pieces: [
      { value: 1, color: p.ooc },
      { value: 0, color: t.color },
    ],
  }));
}

function digitsFor(values: number[]): number {
  const span = Math.max(...values) - Math.min(...values);
  if (span >= 100) return 1;
  if (span >= 1) return 3;
  return 4;
}

/* ------------------------------------------------------------- builders */

export function buildChart(kind: ChartKind, data: Analysis, o: BuildOptions): EChartsOption {
  const { p } = o;
  const st = stamper(kind, data);
  const c = data.charts;

  switch (kind) {
    case "individuals":
    case "moving_range":
    case "xbar":
    case "r":
    case "s": {
      const chart = c[kind];
      const values = chart.points.map((pt) => pt.value);
      const d = digitsFor(values.concat(chart.ucl, chart.lcl));
      const color = kind === "r" || kind === "s" || kind === "moving_range" ? p.series2 : p.series;
      const limits =
        kind === "moving_range"
          ? [
              { name: "UCL", value: chart.ucl },
              { name: "MR̄", value: chart.center, center: true },
            ]
          : [
              { name: "UCL", value: chart.ucl },
              {
                name: kind === "xbar" ? "X̿" : kind === "r" ? "R̄" : kind === "s" ? "S̄" : "x̄",
                value: chart.center,
                center: true,
              },
              { name: "LCL", value: chart.lcl },
            ];
      const option = base(o, chart.points.map((pt) => pt.i), [], d, st);
      option.series = [
        lineSeries(CHARTS[kind].title.split(" (")[0], flagged(values, chart.points.map((pt) => pt.ooc)), color, { sampling: undefined,
          lineStyle: { width: o.hero ? 1.2 : 1.3 },
          markLine: limitMarks(p, limits, d),
          markArea: bandArea(p, kind === "moving_range" ? 0 : chart.lcl, chart.ucl),
        }),
        ...oocSeries(
          chart.points.flatMap((pt, idx) => (pt.ooc ? [[idx, pt.value] as [number, number]] : [])),
          p,
          o.hero ? 7 : 6,
          values.length,
        ),
      ];
      return option;
    }

    case "ewma": {
      const chart = c.ewma;
      const values = chart.points.map((pt) => pt.value);
      const lower = chart.points.map((pt) => pt.lcl);
      const upper = chart.points.map((pt) => pt.ucl);
      const d = digitsFor(upper.concat(lower));
      const option = base(o, chart.points.map((pt) => pt.i), [], d, st);
      option.series = [
        ...varyingBand(p, lower, upper, "ewma-band"),
        lineSeries("EWMA", flagged(values, chart.points.map((pt) => pt.ooc)), p.series, { sampling: undefined,
          lineStyle: { width: 1.6 },
          markLine: limitMarks(p, [{ name: "x̄", value: chart.center, center: true }], d),
        }),
        ...oocSeries(
          chart.points.flatMap((pt, idx) => (pt.ooc ? [[idx, pt.value] as [number, number]] : [])),
          p,
          6,
          values.length,
        ),
      ];
      return option;
    }

    case "cusum": {
      const chart = c.cusum;
      const option = base(o, chart.points.map((pt) => pt.i), ["C⁺", "C⁻"], 3, st);
      option.series = [
        lineSeries(
          "C⁺",
          flagged(chart.points.map((pt) => pt.cplus), chart.points.map((pt) => pt.cplus > chart.h)),
          p.series,
          {
            sampling: undefined,
            lineStyle: { width: 1.6 },
            areaStyle: { color: p.band },
            markLine: limitMarks(p, [
              { name: "+h", value: chart.h },
              { name: "−h", value: -chart.h },
            ], 1),
          },
        ),
        lineSeries(
          "C⁻",
          flagged(chart.points.map((pt) => -pt.cminus), chart.points.map((pt) => pt.cminus > chart.h)),
          p.series2,
          { sampling: undefined, lineStyle: { width: 1.6 }, areaStyle: { color: p.band } },
        ),
        ...oocSeries(
          chart.points.flatMap((pt, idx) =>
            pt.ooc ? [[idx, pt.cplus > chart.h ? pt.cplus : -pt.cminus] as [number, number]] : [],
          ),
          p,
          5,
          chart.points.length,
        ),
      ];
      return option;
    }

    case "pchart": {
      const chart = c.pchart;
      const values = chart.points.map((pt) => pt.p * 100);
      const lower = chart.points.map((pt) => pt.lcl * 100);
      const upper = chart.points.map((pt) => pt.ucl * 100);
      const option = base(o, chart.points.map((pt) => pt.label), [], 2, st);
      (option.yAxis as Record<string, unknown>).axisLabel = {
        color: p.muted,
        fontSize: o.hero ? 12 : 11,
        formatter: (v: number) => `${num(v, 1)}%`,
      };
      option.series = [
        ...varyingBand(p, lower, upper, "p-band"),
        lineSeries(`${cap1(data.dataset.outcome_label)} %`, values, p.warn, {
          showSymbol: true,
          symbolSize: 6,
          sampling: undefined,
          lineStyle: { color: p.warn, width: 1.6 },
          itemStyle: { color: p.warn, borderColor: p.surface, borderWidth: 1 },
          markLine: limitMarks(p, [{ name: "p̄", value: chart.center * 100, center: true }], 2),
        }),
        ...oocSeries(
          chart.points.flatMap((pt, idx) => (pt.ooc ? [[idx, values[idx]] as [number, number]] : [])),
          p,
          9,
        ),
      ];
      return option;
    }

    case "trend": {
      const chart = c.trend;
      const n = chart.points.length;
      const h = chart.forecast.length;
      const labels = Array.from({ length: n + h }, (_, i) => i + 1);
      const after = (xs: number[]): (number | null)[] => [...xs, ...Array<null>(h).fill(null)];
      const before = (xs: number[], k = n): (number | null)[] => [...Array<null>(k).fill(null), ...xs];
      const all = chart.points.map((pt) => pt.value).concat(chart.forecast.map((f) => f.ucl), chart.forecast.map((f) => f.lcl));
      const d = digitsFor(all);
      // Open on the recent tail so the 20-record forecast is legible; the slider reaches the full window.
      const option = base({ ...o, zoom: true }, labels, ["Observed", "Fitted trend", "Forecast"], d, st);
      const tail = Math.min(n, 400);
      if (Array.isArray(option.dataZoom)) {
        option.dataZoom.forEach((z) => Object.assign(z, { startValue: n - tail, endValue: n + h - 1 }));
      }
      const lastObserved = chart.points[n - 1].value;
      option.series = [
        lineSeries("Observed", after(chart.points.map((pt) => pt.value)), p.limit, {
          lineStyle: { color: p.limit, width: 1.2 },
          sampling: undefined,
          markArea: {
            silent: true,
            itemStyle: { color: p.band },
            label: { show: true, position: "insideTop", color: p.muted, fontSize: 11, formatter: "Forecast" },
            data: [[{ xAxis: n }, { xAxis: n + h - 1 }]],
          },
        }),
        lineSeries("Fitted trend", after(chart.points.map((pt) => pt.fit)), p.series, {
          lineStyle: { color: p.series, width: 1.6, type: [6, 4] },
          sampling: undefined,
        }),
        lineSeries("_flo", before(chart.forecast.map((f) => f.lcl)), p.warn, {
          stack: "fband",
          stackStrategy: "all",
          lineStyle: { width: 0, opacity: 0 },
          sampling: undefined,
        }),
        lineSeries(
          "_fspan",
          before(chart.forecast.map((f) => +(f.ucl - f.lcl).toFixed(6))),
          p.warn,
          {
            stack: "fband",
            stackStrategy: "all",
            lineStyle: { width: 0, opacity: 0 },
            areaStyle: { color: p.warn, opacity: 0.16 },
            sampling: undefined,
          },
        ),
        lineSeries("Forecast", before([lastObserved, ...chart.forecast.map((f) => f.value)], n - 1), p.warn, {
          lineStyle: { color: p.warn, width: 2.2 },
          sampling: undefined,
        }),
        lineSeries("95% upper", before(chart.forecast.map((f) => f.ucl)), p.warn, {
          lineStyle: { color: p.warn, width: 1, type: [4, 3], opacity: 0.8 },
          sampling: undefined,
        }),
        lineSeries("95% lower", before(chart.forecast.map((f) => f.lcl)), p.warn, {
          lineStyle: { color: p.warn, width: 1, type: [4, 3], opacity: 0.8 },
          sampling: undefined,
        }),
      ];
      return option;
    }
  }
}

function cap1(s: string) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/* ------------------------------------------------------------- summaries */

export function oocCount(kind: ChartKind, data: Analysis): { ooc: number; total: number } | null {
  if (kind === "trend") return null;
  const pts = data.charts[kind].points as { ooc: boolean }[];
  return { ooc: pts.filter((pt) => pt.ooc).length, total: pts.length };
}

export interface Fact {
  k: string;
  v: string;
}

export function limitFacts(kind: ChartKind, data: Analysis): Fact[] {
  const c = data.charts;
  const u = unitSuffix(data.filter.unit);
  switch (kind) {
    case "individuals":
    case "xbar":
    case "r":
    case "s":
      return [
        ...(kind !== "individuals" ? [{ k: "Subgroup", v: `n = ${c[kind].subgroup}` }] : []),
        { k: "LCL", v: num(c[kind].lcl, 3) },
        { k: "Centre", v: `${num(c[kind].center, 3)}${u}` },
        { k: "UCL", v: num(c[kind].ucl, 3) },
      ];
    case "moving_range":
      return [
        { k: "Centre", v: `${num(c.moving_range.center, 3)}${u}` },
        { k: "UCL", v: num(c.moving_range.ucl, 3) },
      ];
    case "ewma":
      return [
        { k: "λ", v: String(c.ewma.lambda) },
        { k: "Centre", v: `${num(c.ewma.center, 3)}${u}` },
        { k: "σ", v: num(c.ewma.sigma, 3) },
      ];
    case "cusum":
      return [
        { k: "Target", v: `${num(c.cusum.target, 3)}${u}` },
        { k: "k", v: String(c.cusum.k) },
        { k: "h", v: String(c.cusum.h) },
      ];
    case "pchart":
      return [
        { k: "Bins", v: `${c.pchart.points.length} · up to ${c.pchart.bin_size} records each` },
        { k: "p̄", v: pct(c.pchart.center, 2) },
      ];
    case "trend": {
      const last = c.trend.forecast[c.trend.forecast.length - 1];
      return [
        { k: "Slope", v: `${signed(c.trend.slope_pct, 3)}% per record` },
        { k: `At +${c.trend.horizon}`, v: `${num(last?.value, 3)}${u}` },
        { k: "95% band", v: `±${num(last ? (last.ucl - last.lcl) / 2 : 0, 3)}${u} at +${c.trend.horizon}` },
      ];
    }
  }
}

/* ------------------------------------------------------------- CSV export */
const STAMP_COLUMNS = ["time_start", "time_end", "record_first", "record_last"];
export function csvCell(value: string | number | boolean): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
export function toCsv(kind: ChartKind, data: Analysis): string {
  const c = data.charts;
  const st = stamper(kind, data);
  const rows: (string | number | boolean)[][] = [];
  const add = (pos: number, index: number | string, ...rest: (string | number | boolean)[]) =>
    rows.push([index, ...st.csv(pos), ...rest]);
  switch (kind) {
    case "individuals":
    case "moving_range":
    case "xbar":
    case "r":
    case "s":
      rows.push(["index", ...STAMP_COLUMNS, "value", "center", "lcl", "ucl", "out_of_control"]);
      c[kind].points.forEach((pt, k) => add(k, pt.i, pt.value, c[kind].center, c[kind].lcl, c[kind].ucl, pt.ooc));
      break;
    case "ewma":
      rows.push(["index", ...STAMP_COLUMNS, "ewma", "center", "lcl", "ucl", "out_of_control"]);
      c.ewma.points.forEach((pt, k) => add(k, pt.i, pt.value, c.ewma.center, pt.lcl, pt.ucl, pt.ooc));
      break;
    case "cusum":
      rows.push(["index", ...STAMP_COLUMNS, "c_plus", "c_minus", "h", "out_of_control"]);
      c.cusum.points.forEach((pt, k) => add(k, pt.i, pt.cplus, pt.cminus, c.cusum.h, pt.ooc));
      break;
    case "pchart":
      rows.push(["bin", ...STAMP_COLUMNS, "label", "n", "defects", "p", "center", "lcl", "ucl", "out_of_control"]);
      c.pchart.points.forEach((pt, k) => add(k, pt.i, pt.label, pt.n, pt.defects, pt.p, pt.center, pt.lcl, pt.ucl, pt.ooc));
      break;
    case "trend":
      rows.push(["index", ...STAMP_COLUMNS, "observed", "fit", "forecast", "lower_95", "upper_95"]);
      c.trend.points.forEach((pt, k) => add(k, pt.i, pt.value, pt.fit, "", "", ""));
      c.trend.forecast.forEach((f) => add(f.i, f.i, "", "", f.value, f.lcl, f.ucl));
      break;
  }
  // Every row names its source so exports stay traceable after they are merged or renamed.
  const source = data.trace.origin === "simulated" ? "simulation" : data.dataset.source;
  const tail = [data.dataset.id, data.filter.param, source, data.generated_at];
  return rows
    .map((r, k) => [...r, ...(k === 0 ? ["dataset", "parameter", "source", "computed_at"] : tail)].map(csvCell).join(","))
    .join("\n");
}
