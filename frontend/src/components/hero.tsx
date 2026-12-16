"use client";

import { useMemo } from "react";
import { buildChart, CHARTS, limitFacts, oocCount } from "@/lib/charts";
import { dateRange, int, num, pct, unitSuffix } from "@/lib/format";
import type { Analysis, ChartKind, Severity } from "@/lib/types";
import { EChart } from "./echart";
import { Expand, ImageIcon, Table } from "./icons";
import { OocBadge, Provenance, useExports } from "./chart-card";
import { useTheme } from "./theme";
import { cx, Facts, IconButton } from "./ui";

const STATUS: Record<Severity, { label: string; cls: string }> = {
  high: { label: "High alert", cls: "border-ooc/40 bg-ooc/10 text-ooc" },
  medium: { label: "Needs attention", cls: "border-warn/40 bg-warn/10 text-warn" },
  low: { label: "Drifting", cls: "border-line bg-surface-2 text-ink-2" },
  ok: { label: "No active signals", cls: "border-ok/30 bg-ok/10 text-ok" },
};

export function healthTone(score: number) {
  if (score >= 85) return { text: "text-ok", bg: "bg-ok" };
  if (score >= 70) return { text: "text-series", bg: "bg-series" };
  if (score >= 50) return { text: "text-warn", bg: "bg-warn" };
  return { text: "text-ooc", bg: "bg-ooc" };
}

function HealthMeter({ score }: { score: number }) {
  const tone = healthTone(score);
  return (
    <div
      className="relative mt-3 h-1.5"
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={score}
      aria-label="Process health, target 85"
      title={`Process health ${num(score, 1)} of 100. Target 85.`}
    >
      <div className="absolute inset-0 rounded-full bg-surface-2" />
      <div className={cx("absolute inset-y-0 left-0 rounded-full", tone.bg)} style={{ width: `${Math.max(0, Math.min(100, score))}%` }} />
      <span className="absolute -top-0.5 h-2.5 w-px bg-ink" style={{ left: "85%" }} />
    </div>
  );
}

const OOC_CHARTS: Exclude<ChartKind, "trend">[] = [
  "individuals",
  "moving_range",
  "xbar",
  "r",
  "s",
  "ewma",
  "cusum",
  "pchart",
];

export function Overview({ data }: { data: Analysis }) {
  const s = data.summary;
  const pr = data.prediction;
  const worst = data.alerts[0]?.severity ?? "ok";
  const status = STATUS[worst];
  const u = unitSuffix(s.unit);
  const range = dateRange(s.time_start, s.time_end);
  const active = data.alerts.filter((a) => a.severity !== "ok").length;

  const ooc = OOC_CHARTS.reduce(
    (acc, kind) => {
      const c = oocCount(kind, data);
      return c ? { count: acc.count + c.ooc, total: acc.total + c.total } : acc;
    },
    { count: 0, total: 0 },
  );

  const riskRatio = pr.available && pr.risk !== undefined && pr.base_rate ? pr.risk / pr.base_rate : null;

  const tiles: { label: string; value: string; suffix?: string; sub: string; tone?: string; meter?: boolean; title: string }[] = [
    {
      label: "Process health",
      value: num(s.health, 1),
      suffix: "/100",
      sub: `${s.health_label} · target 85`,
      tone: healthTone(s.health).text,
      meter: true,
      title: "100 × (1 − 0.8 × defect rate) × (1 − 0.5 × share outside limits), less 10 points per latest EWMA or CUSUM signal.",
    },
    {
      label: "Outside limits",
      value: pct(ooc.count / Math.max(1, ooc.total), 1),
      sub: `${int(ooc.count)} of ${int(ooc.total)} points`,
      title: "Share of points outside control limits across the eight control charts in this window.",
    },
    {
      label: "Latest value",
      value: num(s.param.latest, 4),
      suffix: u,
      sub: `mean ${num(s.param.mean, 4)}${u}`,
      title: "Most recent record of the monitored parameter, against the window mean.",
    },
    {
      label: `${s.outcome} rate`,
      value: pct(s.defect_rate, 2),
      sub: `${int(s.defects)} of ${int(s.rows)} records`,
      title: "Observed outcome rate in the selected window.",
    },
    pr.available
      ? {
          label: pr.mode === "scenario" ? "Simulated risk" : "Predicted risk",
          value: `${num(pr.risk_pct, 1)}%`,
          sub: `${pr.level ?? "Low"} · ${riskRatio === null ? "zero baseline" : `${num(riskRatio, 2)}× baseline`}`,
          tone: pr.level === "High" ? "text-ooc" : pr.level === "Elevated" ? "text-warn" : undefined,
          title: pr.mode === "scenario"
            ? `Scenario outcome probability over the next ${pr.horizon} records, against the source baseline.`
            : "Mean predicted outcome probability over the latest 30 records, against the window baseline.",
        }
      : {
          label: "Predicted risk",
          value: "–",
          sub: "model unavailable",
          title: "The risk model could not be fitted on this window.",
        },
  ];

  return (
    <section aria-labelledby="overview-title" className="pt-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <p
            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted tabular-nums"
            title={range ? `Data window: ${range}` : undefined}
          >
            <span>{s.param.label}{u}</span>
            <span aria-hidden>·</span>
            <span>{int(s.rows)} records</span>
            <span aria-hidden>·</span>
            <span>{s.group !== "All" ? `tool ${s.group}` : "all tools"}</span>
          </p>
          <h1 id="overview-title" className="mt-1 text-2xl font-semibold tracking-tight">
            {data.dataset.name}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {active > 0 && <span className="text-xs text-muted tabular-nums">{active} active signals</span>}
          <span className={cx("inline-flex h-8 items-center gap-2 rounded-full border px-3 text-[13px] font-medium", status.cls)}>
            <span className="size-1.5 rounded-full bg-current" aria-hidden />
            {status.label}
          </span>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line shadow-card lg:grid-cols-5">
        {tiles.map((t, i) => (
          <div key={t.label} className={cx("bg-surface px-5 py-4", i === 0 && "col-span-2 lg:col-span-1")} title={t.title}>
            <div className="text-xs text-muted">{t.label}</div>
            <div className="mt-1.5 flex items-baseline gap-1">
              <span className={cx("text-[28px] font-semibold leading-none tracking-[-0.03em] tabular-nums", t.tone ?? "text-ink")}>
                {t.value}
              </span>
              {t.suffix && <span className={cx("text-xs", t.tone ?? "text-muted")}>{t.suffix}</span>}
            </div>
            <div className="mt-1 truncate text-xs text-muted tabular-nums">{t.sub}</div>
            {t.meter && <HealthMeter score={s.health} />}
          </div>
        ))}
      </div>
    </section>
  );
}

export function MainChart({ data, onExpand }: { data: Analysis; onExpand: (k: ChartKind) => void }) {
  const { palette } = useTheme();
  const kind: ChartKind = "individuals";
  const s = data.summary;
  const u = unitSuffix(s.unit);
  const { chart, png, csv } = useExports(kind, data);
  const option = useMemo(
    () => (palette ? buildChart(kind, data, { p: palette, zoom: true, hero: true, animate: true }) : null),
    [data, palette],
  );
  const range = dateRange(s.time_start, s.time_end);

  return (
    <section aria-labelledby="main-chart-title" className="flex min-w-0 flex-col lg:flex-1">
      <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 id="main-chart-title" className="text-[15px] font-semibold">
                {CHARTS[kind].title}
              </h2>
              <OocBadge kind={kind} data={data} />
            </div>
            <p className="mt-0.5 text-xs text-muted tabular-nums" title={range ? `Data window: ${range}` : undefined}>
              {s.param.label}{u} · every record in the window
            </p>
            <Provenance kind={kind} data={data} />
          </div>
          <div className="flex items-center gap-1">
            <IconButton label="Download individuals chart as PNG" onClick={png}>
              <ImageIcon />
            </IconButton>
            <IconButton label="Download individuals data as CSV" onClick={csv}>
              <Table />
            </IconButton>
            <IconButton label="Open individuals chart full screen" onClick={() => onExpand(kind)}>
              <Expand />
            </IconButton>
          </div>
        </header>
        <div className="h-[320px] px-3 py-3 lg:h-auto lg:min-h-[300px] lg:flex-1 lg:px-4">
          {option && <EChart ref={chart} kind={kind} data={data} option={option} label={`Individuals chart for ${s.param.label}`} className="h-full w-full" />}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-line px-5 py-3">
          <Facts items={limitFacts(kind, data)} />
          <span className="text-xs text-muted">Scroll or drag to zoom</span>
        </footer>
      </div>
    </section>
  );
}
