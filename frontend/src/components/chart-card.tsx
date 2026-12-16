"use client";

import { useMemo, useRef } from "react";
import { buildChart, CHARTS, limitFacts, oocCount, toCsv } from "@/lib/charts";
import type { Analysis, ChartKind } from "@/lib/types";
import { int } from "@/lib/format";
import { coverage, generatedLabel } from "@/lib/stamps";
import { withCaption } from "@/lib/png";
import { EChart, type EChartHandle } from "./echart";
import { Expand, ImageIcon, Table } from "./icons";
import { useTheme } from "./theme";
import { cx, download, Facts, IconButton } from "./ui";

export function slug(data: Analysis, kind: ChartKind) {
  return `${data.dataset.id}_${data.filter.param}_${kind}`.toLowerCase();
}

export function useExports(kind: ChartKind, data: Analysis) {
  const chart = useRef<EChartHandle>(null);
  const { palette } = useTheme();
  return {
    chart,
    png: async () => {
      const background = palette?.surface ?? "#ffffff";
      const url = chart.current?.toPng(background);
      if (!url) return;
      const cover = coverage(kind, data);
      const captioned = await withCaption(
        url,
        [
          `${CHARTS[kind].title} · ${data.filter.param_label} · ${data.dataset.name}${data.filter.group !== "All" ? ` · ${data.filter.group}` : ""}`,
          cover.line,
          `${data.trace.origin === "simulated" ? "Simulated records" : "Stored records"} · computed ${generatedLabel(data)}`,
        ],
        { background, ink: palette?.ink ?? "#181824", muted: palette?.muted ?? "#61617a" },
      );
      download(`${slug(data, kind)}.png`, captioned);
    },
    csv: () => {
      const blob = new Blob([toCsv(kind, data)], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      download(`${slug(data, kind)}.csv`, url);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
}

export function Provenance({ kind, data, className }: { kind: ChartKind; data: Analysis; className?: string }) {
  const cover = coverage(kind, data);
  return (
    <p className={cx("text-[11px] text-muted tabular-nums", className)} title={cover.title}>
      {cover.line}
    </p>
  );
}
export function OocBadge({ kind, data }: { kind: ChartKind; data: Analysis }) {
  const count = oocCount(kind, data);
  if (!count) return null;
  if (count.ooc === 0)
    return <span className="whitespace-nowrap text-[11px] text-muted tabular-nums">{int(count.total)} points · inside limits</span>;
  return (
    <span className="whitespace-nowrap text-[11px] text-ooc tabular-nums">
      {int(count.ooc)} of {int(count.total)} outside limits
    </span>
  );
}

export function ChartCard({
  kind,
  data,
  wide,
  onExpand,
}: {
  kind: ChartKind;
  data: Analysis;
  wide?: boolean;
  onExpand: (k: ChartKind) => void;
}) {
  const { palette } = useTheme();
  const spec = CHARTS[kind];
  const { chart, png, csv } = useExports(kind, data);
  const option = useMemo(() => (palette ? buildChart(kind, data, { p: palette }) : null), [kind, data, palette]);

  return (
    <article
      className={cx(
        "group flex flex-col rounded-2xl border border-line bg-surface p-5 shadow-card transition-colors hover:border-line-strong",
        wide && "lg:col-span-2",
      )}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold" title={spec.watches}>
            {spec.title}
          </h3>
          <span className="sr-only">{spec.watches}</span>
          <Provenance kind={kind} data={data} className="mt-0.5" />
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <div className="flex items-center gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
            <IconButton label={`Download ${spec.title} as PNG`} onClick={png}>
              <ImageIcon />
            </IconButton>
            <IconButton label={`Download ${spec.title} data as CSV`} onClick={csv}>
              <Table />
            </IconButton>
            <IconButton label={`Open ${spec.title} full screen`} onClick={() => onExpand(kind)}>
              <Expand />
            </IconButton>
          </div>
        </div>
      </header>
      <div className={cx("mt-2", wide ? "h-80" : "h-64")}>
        {option && <EChart ref={chart} kind={kind} data={data} option={option} label={`${spec.title} chart`} className="h-full w-full" />}
      </div>
      <footer className="mt-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-line pt-3">
        <Facts items={limitFacts(kind, data)} />
        <OocBadge kind={kind} data={data} />
      </footer>
    </article>
  );
}
