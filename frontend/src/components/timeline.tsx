"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { EChartsOption } from "echarts";
import { csvCell } from "@/lib/charts";
import { int, num } from "@/lib/format";
import { clockNote, formatMs, isoMs } from "@/lib/stamps";
import type { Analysis, EventSeverity, TimelineEvent, Trace } from "@/lib/types";
import { echarts } from "./echarts-core";
import { Close, SeverityMark, Table } from "./icons";
import { useTheme, type Palette } from "./theme";
import { cx, download, IconButton, Select } from "./ui";

const LANES = [
  { key: "injection", label: "Injected" },
  { key: "risk", label: "Scenario risk" },
  { key: "forecast", label: "Forecast" },
  { key: "ewma", label: "EWMA" },
  { key: "cusum", label: "CUSUM" },
  { key: "individuals", label: "Individuals" },
  { key: "xbar", label: "X̄" },
  { key: "moving_range", label: "MR" },
  { key: "r", label: "R" },
  { key: "s", label: "S" },
  { key: "pchart", label: "p" },
];
const KIND_LABEL: Record<TimelineEvent["kind"], string> = {
  signal: "Chart signal",
  forecast: "Forecast warning",
  risk: "Scenario risk",
  injection: "Scenario input",
};
const SEVERITY_LABEL: Record<EventSeverity, string> = { high: "High", medium: "Medium", low: "Low", ok: "Clear", info: "Input" };
const RANK: Record<EventSeverity, number> = { high: 3, medium: 2, low: 1, ok: 0, info: 0 };
const PAGE = 12;

const laneKey = (e: TimelineEvent) => (e.kind === "signal" ? (e.chart ?? "") : e.kind);
const idWord = (trace: Trace) => trace.id_label;

function when(e: TimelineEvent, trace: Trace): string {
  if (e.start === null || e.end === null) return `${idWord(trace)} ${int(e.first_record)}`;
  if (e.start === e.end) return formatMs(e.start, trace.clock);
  const sameDay = formatMs(e.start, trace.clock, "full").slice(0, 11) === formatMs(e.end, trace.clock, "full").slice(0, 11);
  return `${formatMs(e.start, trace.clock)} to ${formatMs(e.end, trace.clock, sameDay ? "time" : "short")}`;
}

function records(e: TimelineEvent, trace: Trace): string {
  return e.first_record === e.last_record
    ? `${idWord(trace)} ${int(e.first_record)}`
    : `${idWord(trace)}s ${int(e.first_record)} to ${int(e.last_record)}`;
}

function eventsCsv(list: TimelineEvent[], trace: Trace, data: Analysis): string {
  const head = [
    "event_id", "origin", "run", "kind", "chart", "parameter", "severity", "title", "detail",
    "time_start", "time_end", "record_first", "record_last", "points", "status",
    "detected_at", "detected_record", "last_confirmed_at", "window", "subgroup", "bin_size",
    "peak", "limit", "center", "source",
  ];
  const rows = list.map((e) => {
    const x = e.context.extreme as { value: number; limit: number; center: number } | undefined;
    return [
      e.id, e.origin, e.run ?? "", e.kind, e.chart ?? "", e.param, e.severity, e.title, e.detail,
      isoMs(e.start, trace.clock), isoMs(e.end, trace.clock), e.first_record, e.last_record, e.points, e.status,
      e.detected_at, e.detected_record, e.updated_at, e.context.window ?? "", e.context.subgroup ?? "", e.context.bin_size ?? "",
      x?.value ?? "", x?.limit ?? "", x?.center ?? "",
      e.origin === "simulated" ? "simulation" : data.dataset.source,
    ];
  });
  return [head, ...rows].map((r) => r.map((v) => csvCell(v as string | number)).join(",")).join("\n");
}

interface CustomApi {
  value: (dim: number) => number;
  coord: (point: number[]) => number[];
  size: (point: number[]) => number[];
  style: () => object;
}

function severityColor(p: Palette, s: EventSeverity) {
  return s === "high" ? p.ooc : s === "medium" ? p.warn : s === "low" ? p.limit : p.series2;
}

function Lanes({ events, trace, p }: { events: TimelineEvent[]; trace: Trace; p: Palette }) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const lanes = useMemo(() => LANES.filter((l) => events.some((e) => laneKey(e) === l.key)), [events]);

  useEffect(() => {
    if (!host.current) return;
    const instance = echarts.init(host.current, null, { renderer: "canvas" });
    chart.current = instance;
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(host.current);
    return () => {
      observer.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = chart.current;
    if (!instance) return;
    const timed = events.length > 0 && events.every((e) => e.start !== null && e.end !== null);
    const axisText = { color: p.muted, fontFamily: "inherit", fontSize: 11 };
    const renderItem = (_: unknown, api: CustomApi) => {
      const lane = api.value(0);
      const from = api.coord([api.value(1), lane]);
      const to = api.coord([api.value(2), lane]);
      const height = Math.min(18, api.size([0, 1])[1] * 0.55);
      const width = Math.max(to[0] - from[0], 6);
      return {
        type: "rect",
        shape: { x: from[0] - (to[0] - from[0] < 6 ? 3 : 0), y: from[1] - height / 2, width, height, r: 2 },
        style: api.style(),
      };
    };
    const option = {
      animation: false,
      useUTC: trace.clock === "source",
      textStyle: { fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif" },
      grid: { left: 8, right: 16, top: 8, bottom: 40, containLabel: true },
      tooltip: {
        trigger: "item",
        confine: true,
        backgroundColor: p.surface,
        borderColor: p.lineStrong,
        borderWidth: 1,
        padding: [8, 12],
        textStyle: { color: p.ink, fontSize: 12 },
        formatter: (raw: { value: number[] }) => {
          const e = events[raw.value[3]];
          if (!e) return "";
          return `<b>${e.title}</b><div style="color:${p.muted};font-size:11px">${SEVERITY_LABEL[e.severity]} · ${KIND_LABEL[e.kind]} · ${e.status === "active" ? "active" : "ended"}</div>` +
            `<div style="margin-top:4px;font-variant-numeric:tabular-nums">${when(e, trace)}</div>` +
            `<div style="color:${p.muted};font-size:11px">${records(e, trace)}${e.param_label ? ` · ${e.param_label}` : ""}</div>`;
        },
      },
      xAxis: timed
        ? { type: "time", axisLine: { lineStyle: { color: p.line } }, axisTick: { show: false }, axisLabel: { ...axisText, hideOverlap: true }, splitLine: { lineStyle: { color: p.line, type: [2, 4] } } }
        : { type: "value", scale: true, axisLine: { lineStyle: { color: p.line } }, axisTick: { show: false }, axisLabel: { ...axisText, formatter: (v: number) => int(v) }, splitLine: { lineStyle: { color: p.line, type: [2, 4] } }, name: `${idWord(trace)} number`, nameLocation: "middle", nameGap: 26, nameTextStyle: axisText },
      yAxis: {
        type: "category",
        inverse: true,
        data: lanes.map((l) => l.label),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: axisText,
        splitLine: { show: true, lineStyle: { color: p.line } },
      },
      dataZoom: [
        { type: "inside", xAxisIndex: 0, filterMode: "none", throttle: 40 },
        { type: "slider", xAxisIndex: 0, filterMode: "none", height: 16, bottom: 4, borderColor: p.line, backgroundColor: p.surface2, fillerColor: p.band, brushSelect: false, showDataShadow: false, textStyle: { color: p.muted, fontSize: 11 } },
      ],
      series: [
        {
          type: "custom",
          renderItem,
          clip: true,
          encode: { x: [1, 2], y: 0 },
          data: events.map((e, idx) => ({
            value: [lanes.findIndex((l) => l.key === laneKey(e)), timed ? e.start : e.first_record, timed ? e.end : e.last_record, idx],
            itemStyle: { color: severityColor(p, e.severity), opacity: e.status === "active" ? 1 : 0.8 },
          })),
        },
      ],
    } as unknown as EChartsOption;
    instance.setOption(option);
  }, [events, lanes, trace, p]);

  const height = lanes.length * 30 + 70;
  return <div ref={host} role="img" aria-label="Timeline of detected anomalies by chart" style={{ height }} className="w-full" />;
}

function EventTrace({ e, data }: { e: TimelineEvent; data: Analysis }) {
  const trace = data.trace;
  const x = e.context.extreme as { value: number; limit: number; side: string; center: number } | undefined;
  const rows: [string, string][] = [
    ["Event", String(e.id)],
    ["Origin", e.origin === "simulated" ? `Simulation, run ${e.run?.slice(0, 8)}` : `Stored CSV, ${data.dataset.source}`],
    ["Source", `${KIND_LABEL[e.kind]}${e.chart ? `, ${e.chart} chart` : ""}${e.param ? `, ${e.param}` : ""}`],
    ["Times", e.start === null ? "none in the source" : `${isoMs(e.start, trace.clock)} to ${isoMs(e.end, trace.clock)}`],
    ["Records", `${records(e, trace)}${e.points ? ` (${int(e.points)} flagged ${e.kind === "signal" ? "points" : "evaluations"})` : ""}`],
    ["Detected", `${e.detected_at}${e.origin === "simulated" ? ` at record ${int(e.detected_record)}` : " (recomputed on request)"}`],
    ["Last confirmed", e.updated_at],
  ];
  if (e.context.window) rows.push(["Analysis", `window ${int(e.context.window as number)}, subgroup ${e.context.subgroup}, bin ${e.context.bin_size}, sigma from ${String(e.context.sigma_method).replace("_", " ")}`]);
  if (x) rows.push(["Peak", `${num(x.value, 5)} ${x.side} a limit of ${num(x.limit, 5)} (centre ${num(x.center, 5)})`]);
  return (
    <dl className="mt-2 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-lg bg-surface-2 p-3 text-[11px]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="break-words text-ink-2 tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

type Runs = "current" | "all";
type Minimum = "all" | "medium" | "high";

/** Counts for the toolbar button, using the same "this run" default the drawer opens with. */
export function timelineCounts(data: Analysis | null): { total: number; active: number } {
  if (!data) return { total: 0, active: 0 };
  const { timeline } = data;
  const own = timeline.events.filter((e) => timeline.origin !== "simulated" || e.run === timeline.run);
  return { total: own.length, active: own.filter((e) => e.status === "active" && e.kind !== "injection").length };
}

export function TimelineDrawer({ data, open, onClose }: { data: Analysis | null; open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby="timeline-title"
      className="drawer fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-[min(600px,100vw)] max-w-none border-l border-line-strong bg-surface p-0 text-ink shadow-2xl"
    >
      {open && data && <TimelineBody data={data} onClose={onClose} />}
    </dialog>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="bg-surface-2 px-4 py-2.5">
      <div className="text-[11px] text-muted">{label}</div>
      <div className={cx("mt-0.5 text-lg font-semibold leading-tight tabular-nums", tone ?? "text-ink")}>{int(value)}</div>
    </div>
  );
}

function TimelineBody({ data, onClose }: { data: Analysis; onClose: () => void }) {
  const { palette } = useTheme();
  const { timeline, trace } = data;
  const live = timeline.origin === "simulated";
  const [runs, setRuns] = useState<Runs>("current");
  const [scope, setScope] = useState<"all" | "param">("all");
  const [minimum, setMinimum] = useState<Minimum>("all");
  const [shown, setShown] = useState(PAGE);

  const visible = useMemo(
    () =>
      timeline.events.filter(
        (e) =>
          (!live || runs === "all" || e.run === timeline.run) &&
          (scope === "all" || !e.param || e.param === data.filter.param) &&
          (e.severity === "info" || RANK[e.severity] >= (minimum === "high" ? 3 : minimum === "medium" ? 2 : 0)),
      ),
    [timeline, live, runs, scope, minimum, data.filter.param],
  );
  const signals = visible.filter((e) => e.kind !== "injection");
  const active = signals.filter((e) => e.status === "active").length;
  const high = signals.filter((e) => e.severity === "high").length;
  const csv = () => {
    const blob = new Blob([eventsCsv(visible, trace, data)], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    download(`${data.dataset.id}_${live ? "simulated" : "stored"}_timeline.csv`, url);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const note = live
    ? timeline.persistent
      ? "Saved to the local database when detected, so it survives a refresh and a server restart. Detection runs only while the dashboard is open on this line and tool."
      : "The state database could not be opened, so detections are not being saved."
    : "Episodes are recomputed from the CSV for this window and are not logged. Limits are estimated from the window, so another window can flag different points.";

  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-line px-5 pt-5 pb-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="timeline-title" className="text-lg font-semibold tracking-tight">
              Anomaly timeline
            </h2>
            <p className="mt-0.5 truncate text-xs text-muted">
              {data.dataset.name}
              {data.filter.group !== "All" ? ` · ${data.filter.group}` : ""} ·{" "}
              {live ? `simulated run ${timeline.run?.slice(0, 6)}` : "stored CSV, this window"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <IconButton label="Download timeline events as CSV" onClick={csv} disabled={!visible.length}>
              <Table />
            </IconButton>
            <IconButton label="Close timeline" onClick={onClose}>
              <Close />
            </IconButton>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-line bg-line">
          <Stat label="Active now" value={active} tone={active ? "text-ooc" : undefined} />
          <Stat label="High severity" value={high} tone={high ? "text-warn" : undefined} />
          <Stat label="Events in view" value={signals.length} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {live && timeline.runs.length > 1 && (
            <Select id="timeline-runs" label="Simulation runs" value={runs} onChange={(v) => setRuns(v as Runs)} className="w-32">
              <option value="current">This run</option>
              <option value="all">All runs ({timeline.runs.length})</option>
            </Select>
          )}
          <Select id="timeline-scope" label="Parameters" value={scope} onChange={(v) => setScope(v as "all" | "param")} className="w-40">
            <option value="all">All parameters</option>
            <option value="param">{data.filter.param_label}</option>
          </Select>
          <Select id="timeline-severity" label="Minimum severity" value={minimum} onChange={(v) => setMinimum(v as Minimum)} className="w-36">
            <option value="all">All severities</option>
            <option value="medium">Medium and above</option>
            <option value="high">High only</option>
          </Select>
          {timeline.events.length < timeline.total && (
            <span className="text-[11px] text-muted tabular-nums">latest {int(timeline.events.length)} of {int(timeline.total)}</span>
          )}
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
        {visible.length === 0 ? (
          <div className="mt-5 rounded-xl border border-line bg-surface-2 px-4 py-6 text-center">
            <p className="text-sm font-medium">No anomalies in this view</p>
            <p className="mt-1 text-xs text-muted">
              {live ? "Signals appear here as simulated records cross control limits." : "No point in this window is outside its control limits."}
            </p>
          </div>
        ) : (
          <>
            {palette && (
              <div className="mt-3">
                <Lanes events={visible} trace={trace} p={palette} />
              </div>
            )}
            <ol className="flex flex-col">
              {visible.slice(0, shown).map((e) => (
                <li key={e.id} className="grid grid-cols-[18px_minmax(0,1fr)_auto] gap-3 border-t border-line py-3">
                  <span className="mt-0.5">
                    <SeverityMark severity={e.severity} />
                  </span>
                  <div className="min-w-0">
                    <strong className="text-sm font-medium">{e.title}</strong>
                    <p className="mt-0.5 text-xs text-ink-2">{e.detail}</p>
                    <p className="mt-1 text-[11px] text-muted tabular-nums">
                      {when(e, trace)} · {records(e, trace)}
                      {e.param_label ? ` · ${e.param_label}` : ""}
                      {live && e.run && runs === "all" ? ` · run ${e.run.slice(0, 6)}` : ""}
                    </p>
                    <details className="mt-1">
                      <summary className="w-fit cursor-pointer list-none text-[11px] text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink [&::-webkit-details-marker]:hidden">
                        Trace
                      </summary>
                      <EventTrace e={e} data={data} />
                    </details>
                  </div>
                  <span
                    className={cx(
                      "h-fit whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px]",
                      e.status === "active" ? "border-ooc/40 bg-ooc/10 text-ooc" : "border-line text-muted",
                    )}
                    title={`${SEVERITY_LABEL[e.severity]} · ${KIND_LABEL[e.kind]}`}
                  >
                    {e.status === "active" ? "Active" : "Ended"}
                  </span>
                </li>
              ))}
            </ol>
            {visible.length > shown && (
              <button
                type="button"
                onClick={() => setShown((n) => n + PAGE * 4)}
                className="mt-1 h-8 w-full rounded-full border border-line text-[13px] text-ink-2 hover:border-line-strong hover:text-ink"
              >
                Show {int(Math.min(PAGE * 4, visible.length - shown))} more of {int(visible.length - shown)}
              </button>
            )}
          </>
        )}
        <p className="mt-5 text-[11px] text-muted">
          {note} {clockNote(trace)} Signals are control-chart flags, not confirmed defects.
        </p>
      </div>
    </div>
  );
}