"use client";

import type { AnalyzeQuery } from "@/lib/api";
import type { DatasetMeta } from "@/lib/types";
import { CellMark, Moon, Present, Refresh, Sun } from "./icons";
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
  presenting: boolean;
  onDataset: (id: string) => void;
  onChange: (patch: Partial<AnalyzeQuery>) => void;
  onRefresh: () => void;
  onPresent: () => void;
}

export function Topbar({ datasets, query, loading, status, presenting, onDataset, onChange, onRefresh, onPresent }: Props) {
  const { theme, toggle } = useTheme();
  const meta = datasets?.find((d) => d.id === query?.dataset);

  return (
    <header className="relative z-30 border-b border-line bg-bg/85 backdrop-blur-md lg:sticky lg:top-0">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-8 gap-y-3 px-5 py-3 lg:px-10">
        <div className="flex items-center gap-3">
          <CellMark />
          <div className="leading-tight">
            <div className="text-lg font-semibold font-stretch-[118%]">SolarSPC-ML</div>
            <div className="text-xs text-muted">Process control for solar PV manufacturing</div>
          </div>
        </div>

        {datasets && query && (
          <div role="radiogroup" aria-label="Production line" className="flex rounded-lg border border-line bg-surface p-0.5">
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
                    "rounded-md px-3.5 py-1.5 text-sm transition-colors disabled:opacity-40",
                    active ? "bg-surface-2 font-medium text-ink shadow-[inset_0_0_0_1px_var(--line-strong)]" : "text-muted hover:text-ink",
                  )}
                >
                  {d.name}
                </button>
              );
            })}
          </div>
        )}

        <div className="ml-auto flex items-center gap-1">
          <span className="mr-2 hidden rounded-full border border-line px-2.5 py-0.5 text-xs text-muted sm:inline">Academic prototype</span>
          <button
            type="button"
            onClick={onPresent}
            aria-pressed={presenting}
            className={cx(
              "inline-flex h-8 items-center gap-2 rounded-md px-3 text-sm transition-colors",
              presenting ? "bg-series text-bg" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
            )}
          >
            <Present />
            {presenting ? "Exit presentation" : "Present"}
          </button>
          <IconButton label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} onClick={toggle}>
            {theme === "dark" ? <Sun /> : <Moon />}
          </IconButton>
        </div>
      </div>

      {meta && query && (
        <div className="border-t border-line">
          <div className="mx-auto grid max-w-[1440px] grid-cols-2 items-end gap-3 px-5 py-3 sm:flex sm:flex-wrap lg:px-10">
            <Select id="param" label="Parameter" value={query.param} onChange={(v) => onChange({ param: v })} className="sm:w-56">
              {meta.params.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                  {p.unit && p.unit !== "a.u." ? ` (${p.unit})` : ""}
                </option>
              ))}
            </Select>
            {meta.groups && meta.groups_values.length > 0 && (
              <Select id="group" label={meta.groups.label} value={query.group} onChange={(v) => onChange({ group: v })} className="sm:w-44">
                <option value="">All {meta.groups.label.toLowerCase()}s</option>
                {meta.groups_values.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </Select>
            )}
            <Select id="window" label="Analysis window" value={String(query.window)} onChange={(v) => onChange({ window: Number(v) })} className="sm:w-48">
              {WINDOWS.map((w) => (
                <option key={w.value} value={w.value}>
                  {w.label}
                </option>
              ))}
            </Select>
            <Select id="subgroup" label="X̄-R subgroup size" value={String(query.subgroup)} onChange={(v) => onChange({ subgroup: Number(v) })} className="sm:w-36">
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
              className="inline-flex h-9 items-center gap-2 rounded-md border border-line px-3 text-sm text-ink-2 transition-colors hover:border-line-strong hover:text-ink disabled:opacity-50"
            >
              <Refresh className={loading ? "animate-spin" : undefined} />
              Recompute
            </button>
            <p role="status" aria-live="polite" className="col-span-2 text-xs text-muted sm:ml-auto sm:self-center">
              {status}
            </p>
          </div>
        </div>
      )}
      <div className="relative h-0.5 overflow-hidden" aria-hidden>
        {loading && <span className="progress-bar absolute inset-y-0 left-0 w-1/3 bg-series" />}
      </div>
    </header>
  );
}
