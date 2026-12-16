import type { Analysis, ChartKind, Trace } from "./types";
import { int } from "./format";

const LOCALE = "en-IN";
type Clock = Trace["clock"];
export type TimeStyle = "full" | "short" | "time";

const OPTIONS: Record<TimeStyle, Intl.DateTimeFormatOptions> = {
  full: { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false },
  short: { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false },
  time: { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false },
};
const formatters = new Map<string, Intl.DateTimeFormat>();

/** Simulated records are real instants, shown in the browser's zone. Source timestamps carry no zone, so they are shown as written. */
export function formatMs(ms: number, clock: Clock, style: TimeStyle = "full"): string {
  const key = `${clock}:${style}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(LOCALE, { ...OPTIONS[style], timeZone: clock === "source" ? "UTC" : undefined });
    formatters.set(key, f);
  }
  return f.format(ms);
}

/** ISO 8601 for exports. Real instants end in Z. Source timestamps stay zone-less, exactly as in the CSV. */
export function isoMs(ms: number | null | undefined, clock: Clock): string {
  if (ms === null || ms === undefined) return "";
  const iso = new Date(ms).toISOString();
  return clock === "source" ? iso.slice(0, 19) : iso;
}

export function zoneName(): string {
  const part = new Intl.DateTimeFormat(LOCALE, { timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName");
  return part?.value ?? "local time";
}

export function clockNote(trace: Trace): string {
  if (trace.clock === "utc") return `Simulated clock, shown in your time zone (${zoneName()}).`;
  if (trace.clock === "source") return "Timestamps as written in the source CSV. The file states no time zone.";
  return "The source CSV has no timestamps, so records are identified by CSV row.";
}

export function generatedLabel(data: Analysis): string {
  return formatMs(Date.parse(data.generated_at), "utc", "full");
}

interface Span {
  first: number;
  last: number;
  /** 1-based step into the forecast when the position is projected, otherwise 0. */
  ahead: number;
}

export interface Stamper {
  /** Short x-axis label. */
  axis: (pos: number) => string;
  /** Tooltip lines: timestamp first, then record ids. */
  lines: (pos: number) => string[];
  /** Export columns: time_start, time_end, record_first, record_last. */
  csv: (pos: number) => (string | number)[];
}

export function stamper(kind: ChartKind, data: Analysis): Stamper {
  const { trace, filter } = data;
  const n = trace.ids.length;
  const { times, clock } = trace;
  const horizon = trace.future.ids?.length ?? trace.future.times?.length ?? data.charts.trend.forecast.length;
  const spanOf = (pos: number): Span => {
    switch (kind) {
      case "xbar":
      case "r":
      case "s": {
        const first = pos * filter.subgroup;
        return { first, last: Math.min(first + filter.subgroup, n) - 1, ahead: 0 };
      }
      case "pchart": {
        const first = pos * filter.bin_size;
        return { first, last: Math.min(first + filter.bin_size, n) - 1, ahead: 0 };
      }
      case "moving_range":
        return { first: pos + 1, last: pos + 1, ahead: 0 };
      case "trend":
        if (pos >= n) return { first: n - 1, last: n - 1, ahead: Math.min(pos - n + 1, horizon) };
        return { first: pos, last: pos, ahead: 0 };
      default:
        return { first: pos, last: pos, ahead: 0 };
    }
  };
  const horizonEnd = trace.future.times?.[trace.future.times.length - 1];
  const wide = times && times.length ? (horizonEnd ?? times[times.length - 1]) - times[0] : 0;
  const style: TimeStyle = wide < 86_400_000 ? "time" : "short";
  const idAt = (s: Span, which: "first" | "last") =>
    s.ahead ? trace.future.ids?.[s.ahead - 1] : trace.ids[Math.max(0, Math.min(n - 1, s[which]))];
  const timeAt = (s: Span, which: "first" | "last") =>
    s.ahead ? trace.future.times?.[s.ahead - 1] : times?.[Math.max(0, Math.min(n - 1, s[which]))];
  const idText = (id: number | undefined) => (id === undefined ? "" : int(id));

  return {
    axis(pos) {
      const s = spanOf(pos);
      const t = timeAt(s, "last");
      if (t !== undefined) return formatMs(t, clock, style);
      const id = idAt(s, "last");
      return id === undefined ? `+${s.ahead}` : `#${idText(id)}`;
    },
    lines(pos) {
      const s = spanOf(pos);
      const out: string[] = [];
      const a = timeAt(s, "first");
      const b = timeAt(s, "last");
      if (b !== undefined && a !== undefined) {
        const tail = s.ahead ? " (projected)" : "";
        out.push(a === b ? `${formatMs(b, clock)}${tail}` : `${formatMs(a, clock)} to ${formatMs(b, clock, style === "time" ? "time" : "short")}`);
      }
      if (s.ahead) {
        const id = idAt(s, "last");
        out.push(id === undefined ? `${s.ahead} records after the last observation` : `${trace.id_label} ${idText(id)} (projected)`);
      } else if (s.first === s.last) {
        out.push(`${trace.id_label} ${idText(idAt(s, "first"))}`);
      } else {
        out.push(`${trace.id_label}s ${idText(idAt(s, "first"))} to ${idText(idAt(s, "last"))} (${s.last - s.first + 1} records)`);
      }
      return out;
    },
    csv(pos) {
      const s = spanOf(pos);
      return [isoMs(timeAt(s, "first"), clock), isoMs(timeAt(s, "last"), clock), idAt(s, "first") ?? "", idAt(s, "last") ?? ""];
    },
  };
}

/** What a chart covers, for captions and exports. */
export function coverage(kind: ChartKind, data: Analysis): { line: string; title: string } {
  const { trace } = data;
  const n = trace.ids.length;
  const last = kind === "trend" && trace.future.times ? trace.future.times[trace.future.times.length - 1] : trace.times?.[n - 1];
  const first = trace.times?.[0];
  const parts: string[] = [];
  if (first !== undefined && last !== undefined) parts.push(`${formatMs(first, trace.clock, "short")} to ${formatMs(last, trace.clock, "short")}`);
  if (trace.ordered) parts.push(`${trace.id_label.toLowerCase()}s ${int(trace.ids[0])} to ${int(trace.ids[n - 1])}`);
  else parts.push(`${int(n)} records`);
  const full = [
    first !== undefined && last !== undefined ? `${formatMs(first, trace.clock)} to ${formatMs(last, trace.clock)}` : null,
    `${trace.id_label}s ${int(trace.ids[0])} to ${int(trace.ids[n - 1])}${trace.ordered ? "" : " (not in file order)"}`,
    kind === "trend" ? "Forecast timestamps are projected from the median record spacing." : null,
    clockNote(trace),
    `Computed ${generatedLabel(data)}.`,
  ].filter(Boolean);
  return { line: parts.join(" · "), title: full.join("\n") };
}
