"use client";

import { useRef } from "react";
import type { Analysis, ChartKind, View } from "@/lib/types";
import { int } from "@/lib/format";
import { ChartCard } from "./chart-card";
import { cx } from "./ui";

const TABS: { view: View; label: string; hint: string; charts: ChartKind[] }[] = [
  {
    view: "all",
    label: "All charts",
    hint: "Every control chart: I, MR, X̄, R, S, EWMA, CUSUM, p, plus the forecast.",
    charts: ["individuals", "moving_range", "xbar", "r", "s", "ewma", "cusum", "pchart", "trend"],
  },
  {
    view: "mean",
    label: "Mean & drift",
    hint: "Is the process centre moving? Individuals, subgroup means, EWMA and CUSUM.",
    charts: ["individuals", "xbar", "ewma", "cusum"],
  },
  {
    view: "variation",
    label: "Variation",
    hint: "Is the spread or the defect rate growing? Moving range, subgroup range, subgroup sigma and p chart.",
    charts: ["moving_range", "r", "s", "pchart"],
  },
  { view: "forecast", label: "Forecast", hint: "Where is the parameter heading?", charts: ["trend"] },
];

export function Workbench({
  data,
  view,
  onView,
  onExpand,
}: {
  data: Analysis;
  view: View;
  onView: (v: View) => void;
  onExpand: (k: ChartKind) => void;
}) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const active = TABS.find((t) => t.view === view) ?? TABS[0];

  const onKey = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = (idx + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length;
    onView(TABS[next].view);
    tabRefs.current[next]?.focus();
  };

  return (
    <section aria-labelledby="charts-title" className="pt-10">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 id="charts-title" className="text-xl font-semibold tracking-tight">
            Control charts
          </h2>
          <p className="mt-0.5 text-xs text-muted tabular-nums">
            {data.filter.param_label} · {int(data.summary.rows)} records · subgroups of {data.filter.subgroup} ·{" "}
            {data.dataset.outcome_label} bins of {int(data.filter.bin_size)}
          </p>
        </div>
        <div role="tablist" aria-label="Chart groups" className="flex flex-wrap rounded-full border border-line bg-surface p-0.5">
          {TABS.map((t, i) => {
            const selected = t.view === view;
            return (
              <button
                key={t.view}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                role="tab"
                id={`tab-${t.view}`}
                aria-selected={selected}
                aria-controls={`panel-${t.view}`}
                tabIndex={selected ? 0 : -1}
                onKeyDown={(e) => onKey(e, i)}
                onClick={() => onView(t.view)}
                title={t.hint}
                className={cx(
                  "h-7 whitespace-nowrap rounded-full px-3 text-[13px] transition-colors",
                  selected
                    ? "bg-series/10 font-medium text-ink ring-1 ring-inset ring-series/30"
                    : "text-muted hover:text-ink",
                )}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      <div id={`panel-${active.view}`} role="tabpanel" aria-labelledby={`tab-${active.view}`} className="mt-5">
        <div className="grid gap-4 lg:grid-cols-2">
          {active.charts.map((k, i) => (
            <ChartCard
              key={`${active.view}-${k}`}
              kind={k}
              data={data}
              wide={active.charts.length % 2 === 1 && (active.view === "all" ? k === "trend" : i === 0)}
              onExpand={onExpand}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
