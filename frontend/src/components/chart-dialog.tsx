"use client";

import { useEffect, useMemo, useRef } from "react";
import { buildChart, CHARTS, limitFacts } from "@/lib/charts";
import type { Analysis, ChartKind } from "@/lib/types";
import { EChart } from "./echart";
import { Close, ImageIcon, Table } from "./icons";
import { OocBadge, Provenance, useExports } from "./chart-card";
import { useTheme } from "./theme";
import { Facts } from "./ui";

export function ChartDialog({
  kind,
  data,
  onClose,
}: {
  kind: ChartKind | null;
  data: Analysis | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (kind && !dialog.open) dialog.showModal();
    if (!kind && dialog.open) dialog.close();
  }, [kind]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-auto h-[min(92vh,980px)] w-[min(96vw,1600px)] max-w-none rounded-2xl border border-line-strong bg-surface p-0 text-ink"
      aria-label={kind ? CHARTS[kind].title : "Chart"}
    >
      {kind && data && <DialogBody kind={kind} data={data} onClose={onClose} />}
    </dialog>
  );
}

function DialogBody({ kind, data, onClose }: { kind: ChartKind; data: Analysis; onClose: () => void }) {
  const { palette } = useTheme();
  const spec = CHARTS[kind];
  const { chart, png, csv } = useExports(kind, data);
  const option = useMemo(
    () => (palette ? buildChart(kind, data, { p: palette, zoom: true, hero: true, animate: true }) : null),
    [kind, data, palette],
  );

  return (
    <div className="grid h-full grid-rows-[auto_1fr] lg:grid-cols-[1fr_320px] lg:grid-rows-1">
      <div className="flex min-h-0 flex-col p-6 lg:p-8">
        <header className="flex items-start justify-between gap-6">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">{spec.title}</h2>
            <p className="mt-1 text-sm text-muted">
              {data.filter.param_label} on {data.dataset.name}. Scroll or drag the slider to zoom.
            </p>
            <Provenance kind={kind} data={data} className="mt-1" />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-line px-3 text-sm text-ink-2 hover:border-line-strong hover:text-ink"
          >
            <Close /> Close
          </button>
        </header>
        <div className="mt-6 min-h-[320px] flex-1">
          {option && <EChart ref={chart} kind={kind} data={data} option={option} label={`${spec.title} chart, zoomable`} className="h-full w-full" />}
        </div>
      </div>

      <aside className="overflow-y-auto border-t border-line bg-surface-2 p-6 lg:border-t-0 lg:border-l lg:p-8">
        <h3 className="text-sm font-semibold">What it watches</h3>
        <p className="mt-1 text-sm text-ink-2">{spec.watches}</p>

        <h3 className="mt-6 text-sm font-semibold">Limits</h3>
        <p className="mt-1 text-base text-ink tabular-nums">{spec.formula}</p>
        <Facts items={limitFacts(kind, data)} className="mt-2 flex-col" />
        <div className="mt-2">
          <OocBadge kind={kind} data={data} />
        </div>

        <h3 className="mt-6 text-sm font-semibold">How to read it</h3>
        <p className="mt-1 text-sm text-ink-2">{spec.read}</p>

        <div className="mt-8 flex flex-col gap-2">
          <button
            type="button"
            onClick={png}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-line bg-surface px-3 text-sm text-ink-2 hover:border-line-strong hover:text-ink"
          >
            <ImageIcon /> Download PNG
          </button>
          <button
            type="button"
            onClick={csv}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-line bg-surface px-3 text-sm text-ink-2 hover:border-line-strong hover:text-ink"
          >
            <Table /> Download data (CSV)
          </button>
        </div>
      </aside>
    </div>
  );
}
