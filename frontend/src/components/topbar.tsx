"use client";

import type { AnalyzeQuery } from "@/lib/api";
import type { DatasetMeta } from "@/lib/types";
import { CellMark, History, Moon, Present, Refresh, Sun } from "./icons";
import { useTheme } from "./theme";
import { cx, IconButton, Select } from "./ui";

export const WINDOWS = [
  { value: 600, label: "Last 600 records" },
  { value: 1200, label: "Last 1,200 records" },
  { value: 2000, label: "Last 2,000 records" },
  { value: 5000, label: "Last 5,000 records" },
  { value: 20000, label: "All records" },
];

interface Props {
  datasets: DatasetMeta[] | null;
  query: AnalyzeQuery | null;
  loading: boolean;
  status: string;
  updated: string;
  presenting: boolean;
  live: boolean;
  anomaly: string | null;
  canInject: boolean;
  onToggle: () => void;
  onInject: () => void;
  onNewRun: () => void;
  timeline: { total: number; active: number; open: boolean } | null;
  onTimeline: () => void;
  onDataset: (id: string) => void;
  onChange: (patch: Partial<AnalyzeQuery>) => void;
  onRefresh: () => void;
  onPresent: () => void;
}

export function Topbar({
  datasets,
  query,
  loading,
  status,
  updated,
  presenting,
  live,
  anomaly,
  canInject,
  onToggle,
  onInject,
  onNewRun,
  timeline,
  onTimeline,
  onDataset,
  onChange,
  onRefresh,
  onPresent,
}: Props) {
  const { theme, toggle } = useTheme();
  const meta = datasets?.find((d) => d.id === query?.dataset);

  return (
    <header className="relative z-30 border-b border-line bg-bg lg:sticky lg:top-0">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3 lg:px-8">
        <div className="flex items-center gap-2.5" title="SolarSPC-ML · statistical process control for solar PV manufacturing">
          <CellMark />
          <span className="text-[15px] font-semibold tracking-tight">SolarSPC-ML</span>
        </div>

        {datasets && query && (
          <div role="radiogroup" aria-label="Production line" className="flex rounded-full border border-line bg-surface p-0.5">
            {datasets.map((d) => {
              const active = d.id === query.dataset;
              return (
                <button
                  key={d.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={!d.available}
                  onClick={() => !active && onDataset(d.id)}
                  className={cx(
                    "h-7 rounded-full px-3 text-[13px] transition-colors disabled:opacity-40",
                    active
                      ? "bg-series/10 font-medium text-ink ring-1 ring-inset ring-series/30"
                      : "text-muted hover:text-ink",
                  )}
                >
                  {d.name}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-label="Simulated live data"
            aria-checked={live}
            onClick={onToggle}
            className="inline-flex h-8 items-center gap-2 rounded-full border border-line px-3 text-[13px] hover:border-line-strong"
          >
            <span className={cx("flex h-4 w-7 items-center rounded-full p-0.5", live ? "justify-end bg-series" : "bg-muted")}>
              <span className="size-3 rounded-full bg-bg" />
            </span>
            {live ? "Simulated live" : "Stored data"}
          </button>
          {live && (
            <button
              type="button"
              disabled={!canInject || Boolean(anomaly)}
              onClick={onInject}
              className="h-8 rounded-full border border-ooc/40 bg-ooc/10 px-3 text-[13px] text-ooc hover:border-ooc disabled:opacity-60"
            >
              {anomaly ? `Simulating · ${meta?.params.find((p) => p.key === anomaly)?.label ?? anomaly}` : "Simulate anomaly"}
            </button>
          )}
          {live && (
            <button
              type="button"
              disabled={loading}
              onClick={onNewRun}
              title="Start a fresh simulated stream. The timeline keeps the earlier runs."
              className="h-8 rounded-full border border-line px-3 text-[13px] text-ink-2 hover:border-line-strong hover:text-ink disabled:opacity-60"
            >
              New run
            </button>
          )}
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <span className="mr-1 hidden items-center gap-1.5 text-xs text-muted sm:inline-flex" title={status}>
            <span className={cx("size-1.5 rounded-full", loading ? "animate-pulse bg-warn" : "bg-series")} aria-hidden />
            {loading ? "Updating…" : updated ? `Updated ${updated}` : "Ready"}
          </span>
          {timeline && (
            <button
              type="button"
              onClick={onTimeline}
              aria-haspopup="dialog"
              aria-expanded={timeline.open}
              title="Anomaly timeline: every detection with its time and records"
              className={cx(
                "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] transition-colors",
                timeline.open ? "bg-series/10 text-ink ring-1 ring-inset ring-series/30" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
              )}
            >
              <History />
              Timeline
              {timeline.total > 0 && (
                <span
                  className={cx(
                    "inline-flex h-[18px] min-w-[18px] items-center justify-center gap-1 rounded-full px-1.5 text-[11px] font-medium tabular-nums",
                    timeline.active ? "bg-ooc/15 text-ooc" : "bg-surface-2 text-muted",
                  )}
                  aria-label={timeline.active ? `${timeline.active} active of ${timeline.total} events` : `${timeline.total} events`}
                >
                  {timeline.active > 0 && <span className="size-1.5 animate-pulse rounded-full bg-current" aria-hidden />}
                  {timeline.active || timeline.total}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onPresent}
            aria-pressed={presenting}
            className={cx(
              "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] transition-colors",
              presenting ? "bg-series/10 text-ink ring-1 ring-inset ring-series/30" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
            )}
          >
            <Present />
            {presenting ? "Exit" : "Present"}
          </button>
          <IconButton label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} onClick={toggle}>
            {theme === "dark" ? <Sun /> : <Moon />}
          </IconButton>
        </div>
      </div>

      {meta && query && (
        <div className="border-t border-line">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-2 px-5 py-2.5 lg:px-8">
            <Select id="param" label="Parameter" value={query.param} onChange={(v) => onChange({ param: v })} className="w-44 sm:w-52">
              {meta.params.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                  {p.unit && p.unit !== "a.u." ? ` (${p.unit})` : ""}
                </option>
              ))}
            </Select>
            {meta.groups && meta.groups_values.length > 0 && (
              <Select id="group" label={meta.groups.label} value={query.group} onChange={(v) => onChange({ group: v })} className="w-32 sm:w-36">
                <option value="">All {meta.groups.label.toLowerCase()}s</option>
                {meta.groups_values.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </Select>
            )}
            <Select id="window" label="Analysis window" value={String(query.window)} onChange={(v) => onChange({ window: Number(v) })} className="w-40 sm:w-44">
              {WINDOWS.map((w) => (
                <option key={w.value} value={w.value}>
                  {w.label}
                </option>
              ))}
            </Select>
            <Select id="subgroup" label="X̄-R subgroup size" value={String(query.subgroup)} onChange={(v) => onChange({ subgroup: Number(v) })} className="w-24">
              {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                <option key={n} value={n}>
                  n = {n}
                </option>
              ))}
            </Select>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-[13px] text-ink-2 transition-colors hover:border-line-strong hover:text-ink disabled:opacity-50"
            >
              <Refresh className={loading ? "animate-spin" : undefined} />
              Recompute
            </button>
            <p role="status" aria-live="polite" className="sr-only">
              {status}
            </p>
          </div>
        </div>
      )}
      <div className="relative h-px overflow-hidden" aria-hidden>
        {loading && <span className="progress-bar absolute inset-y-0 left-0 w-1/3 bg-series" />}
      </div>
    </header>
  );
}
