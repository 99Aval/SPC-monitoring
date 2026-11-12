"use client";

import { useRef } from "react";
import type { Analysis, ChartKind, View } from "@/lib/types";
import { int } from "@/lib/format";
import { ChartCard } from "./chart-card";
import { cx } from "./ui";

const TABS: { view: View; label: string; hint: string; charts: ChartKind[] }[] = [
  { view: "mean", label: "Mean and drift", hint: "Is the process centre moving?", charts: ["ewma", "xbar", "cusum"] },
  { view: "variation", label: "Variation and quality", hint: "Is the spread or the defect rate growing?", charts: ["pchart", "moving_range", "r"] },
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
    <section aria-labelledby="charts-title" className="pt-14">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h2 id="charts-title" className="text-3xl font-semibold font-stretch-[118%]">
            Control charts
          </h2>
          <p className="mt-1 max-w-[70ch] text-ink-2">
            {data.filter.param_label} over {int(data.summary.rows)} records, subgroups of {data.filter.subgroup},{" "}
            {data.dataset.outcome_label} bins of {int(data.filter.bin_size)}.
          </p>
        </div>
        <div role="tablist" aria-label="Chart groups" className="flex rounded-lg border border-line bg-surface p-0.5">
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
                className={cx(
                  "rounded-md px-4 py-2 text-sm transition-colors",
                  selected ? "bg-surface-2 font-medium text-ink shadow-[inset_0_0_0_1px_var(--line-strong)]" : "text-muted hover:text-ink",
                )}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      <div id={`panel-${active.view}`} role="tabpanel" aria-labelledby={`tab-${active.view}`} className="mt-6">
        <p className="mb-4 text-sm text-muted">{active.hint}</p>
        <div className="grid gap-5 lg:grid-cols-2">
          {active.charts.map((k, i) => (
            <ChartCard key={`${active.view}-${k}`} kind={k} data={data} wide={i === 0} onExpand={onExpand} />
          ))}
        </div>
      </div>
    </section>
  );
}
