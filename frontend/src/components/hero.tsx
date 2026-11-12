"use client";

import { useMemo } from "react";
import { buildChart, CHARTS, limitFacts } from "@/lib/charts";
import { cap, dateRange, int, num, pct, unitSuffix } from "@/lib/format";
import type { Analysis, ChartKind, Severity } from "@/lib/types";
import { EChart } from "./echart";
import { Expand, ImageIcon, Table } from "./icons";
import { OocBadge, useExports } from "./chart-card";
import { useTheme } from "./theme";
import { cx, Facts, IconButton } from "./ui";

const VERDICT: Record<Severity, (label: string) => string> = {
  high: (l) => `${l} is out of control.`,
  medium: (l) => `${l} needs attention.`,
  low: (l) => `${l} is in control, but drifting.`,
  ok: (l) => `${l} is in control.`,
};

const VERDICT_COLOR: Record<Severity, string> = {
  high: "text-ooc",
  medium: "text-warn",
  low: "text-ink",
  ok: "text-ink",
};

export function healthTone(score: number) {
  if (score >= 85) return { text: "text-ok", bg: "bg-ok" };
  if (score >= 70) return { text: "text-series", bg: "bg-series" };
  if (score >= 50) return { text: "text-warn", bg: "bg-warn" };
  return { text: "text-ooc", bg: "bg-ooc" };
}

const BANDS = [
  { from: 0, to: 50, label: "Critical" },
  { from: 50, to: 70, label: "Watch" },
  { from: 70, to: 85, label: "Stable" },
  { from: 85, to: 100, label: "Excellent" },
];

function HealthGauge({ score, label }: { score: number; label: string }) {
  const tone = healthTone(score);
  return (
    <div className="flex flex-col">
      <span className="text-sm text-muted">Process health</span>
      <div className="mt-1 flex items-baseline gap-2">
        <span className={cx("text-[4.5rem] leading-none font-semibold font-stretch-[72%] tabular-nums", tone.text)}>
          {num(score, 1)}
        </span>
        <span className="text-lg text-muted">/ 100</span>
      </div>
      <div className="mt-4" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score} aria-label={`Process health ${label}`}>
        <div className="relative flex h-2 gap-0.5">
          {BANDS.map((b) => {
            const active = score >= b.from && (score < b.to || (b.to === 100 && score <= 100));
            return (
              <span
                key={b.label}
                style={{ flexGrow: b.to - b.from }}
                className={cx("h-full rounded-[2px]", active ? tone.bg : "bg-line")}
              />
            );
          })}
          <span
            className="absolute -top-1.5 h-5 w-[3px] -translate-x-1/2 rounded-full bg-ink shadow-[0_0_0_2px_var(--bg)]"
            style={{ left: `${Math.max(0, Math.min(100, score))}%` }}
          />
        </div>
        <div className="mt-2 flex text-xs text-muted">
          {BANDS.map((b) => (
            <span key={b.label} style={{ flexGrow: b.to - b.from, flexBasis: 0 }} className={cx(b.label === label && "font-medium text-ink")}>
              {b.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Hero({ data, onExpand }: { data: Analysis; onExpand: (k: ChartKind) => void }) {
  const { palette } = useTheme();
  const s = data.summary;
  const pr = data.prediction;
  const worst = data.alerts[0]?.severity ?? "ok";
  const kind: ChartKind = "individuals";
  const { chart, png, csv } = useExports(kind, data);
  const option = useMemo(
    () => (palette ? buildChart(kind, data, { p: palette, zoom: true, hero: true, animate: true }) : null),
    [data, palette],
  );
  const u = unitSuffix(s.unit);
  const range = dateRange(s.time_start, s.time_end);
  const outShare = 1 - s.control_share;

  const scope = [
    `${int(s.rows)} records`,
    s.group !== "All" ? `tool ${s.group}` : null,
    range,
  ].filter(Boolean);

  return (
    <section aria-labelledby="verdict" className="pt-10 pb-8">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-end">
        <div>
          <p className="text-sm text-muted">
            {data.dataset.name}, {scope.join(", ")}
          </p>
          <h1
            id="verdict"
            className={cx(
              "mt-3 max-w-[22ch] text-4xl font-semibold tracking-[-0.01em] font-stretch-[125%] sm:text-5xl",
              VERDICT_COLOR[worst],
            )}
          >
            {VERDICT[worst](s.param.label)}
          </h1>
          <p className="mt-4 max-w-[68ch] text-lg text-ink-2">
            {pct(outShare, 2)} of points across seven control charts sit outside their limits.{" "}
            {pr.available
              ? `Predicted ${pr.outcome} risk for the latest 30 records is ${num(pr.risk_pct, 1)}%, against a ${pct(pr.base_rate)} baseline.`
              : `The risk model is unavailable for this window: ${pr.reason}.`}
          </p>
        </div>
        <HealthGauge score={s.health} label={s.health_label} />
      </div>

      <div className="mt-10 overflow-hidden rounded-xl border border-line bg-surface">
        <div className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5 lg:px-6">
          <div>
            <h2 className="text-lg font-semibold">
              {CHARTS[kind].title}: {s.param.label}
              {s.unit && s.unit !== "a.u." ? ` (${s.unit})` : ""}
            </h2>
            <p className="mt-0.5 text-sm text-muted">Every record in the window. Drag the slider or scroll on the chart to zoom into a run.</p>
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
        </div>
        <div className="h-[380px] px-3 pt-4 lg:px-4">
          {option && <EChart ref={chart} option={option} label={`Individuals chart for ${s.param.label}`} className="h-full w-full" />}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 pb-4 lg:px-6">
          <Facts items={limitFacts(kind, data)} />
          <OocBadge kind={kind} data={data} />
        </div>

        <dl className="grid grid-cols-2 gap-px border-t border-line bg-line sm:grid-cols-3 lg:grid-cols-6">
          {[
            { k: "Mean", v: `${num(s.param.mean, 3)}${u}` },
            { k: "Std deviation", v: num(s.param.std, 3) },
            { k: "Latest record", v: `${num(s.param.latest, 3)}${u}` },
            { k: "Observed range", v: `${num(s.param.min, 2)} to ${num(s.param.max, 2)}` },
            { k: `${cap(s.outcome)} rate`, v: `${pct(s.defect_rate, 2)}`, sub: `${int(s.defects)} of ${int(s.rows)}` },
            { k: "Records analysed", v: int(s.rows), sub: `of ${int(s.rows_available)} available` },
          ].map((f) => (
            <div key={f.k} className="bg-surface px-5 py-4 lg:px-6">
              <dt className="text-xs text-muted">{f.k}</dt>
              <dd className="mt-1 text-xl font-medium tabular-nums">{f.v}</dd>
              {f.sub && <dd className="text-xs text-muted tabular-nums">{f.sub}</dd>}
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
