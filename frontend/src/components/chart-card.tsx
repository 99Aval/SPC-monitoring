"use client";

import { useMemo, useRef } from "react";
import { buildChart, CHARTS, limitFacts, oocCount, toCsv } from "@/lib/charts";
import type { Analysis, ChartKind } from "@/lib/types";
import { int } from "@/lib/format";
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
    png: () => {
      const url = chart.current?.toPng(palette?.surface ?? "#ffffff");
      if (url) download(`${slug(data, kind)}.png`, url);
    },
    csv: () => {
      const blob = new Blob([toCsv(kind, data)], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      download(`${slug(data, kind)}.csv`, url);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
}

export function OocBadge({ kind, data }: { kind: ChartKind; data: Analysis }) {
  const count = oocCount(kind, data);
  if (!count) return null;
  if (count.ooc === 0)
    return <span className="whitespace-nowrap text-xs text-ok">All {int(count.total)} inside limits</span>;
  return (
    <span className="whitespace-nowrap text-xs text-ooc">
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
    <article className={cx("flex flex-col rounded-xl border border-line bg-surface p-5", wide && "lg:col-span-2")}>
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold">{spec.title}</h3>
          <p className="mt-0.5 max-w-[62ch] text-sm text-muted">{spec.watches}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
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
      </header>
      <div className={cx("mt-4", wide ? "h-80" : "h-64")}>
        {option && <EChart ref={chart} option={option} label={`${spec.title} chart`} className="h-full w-full" />}
      </div>
      <footer className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-line pt-3">
        <Facts items={limitFacts(kind, data)} />
        <OocBadge kind={kind} data={data} />
      </footer>
    </article>
  );
}
