const LOCALE = "en-IN";

export function num(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "–";
  return Number(value).toLocaleString(LOCALE, { maximumFractionDigits: digits });
}

export function int(value: number | null | undefined): string {
  return num(value, 0);
}

export function pct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined) return "–";
  return `${num(value * 100, digits)}%`;
}

export function signed(value: number, digits = 3): string {
  return `${value >= 0 ? "+" : "−"}${num(Math.abs(value), digits)}`;
}

export function cap(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

export function humanize(feature: string): string {
  return feature.replaceAll("_", " ");
}

export function dateRange(start: string | null, end: string | null): string | null {
  if (!start || !end) return null;
  const a = new Date(start.replace(" ", "T"));
  const b = new Date(end.replace(" ", "T"));
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" };
  return `${a.toLocaleString(LOCALE, opts)} to ${b.toLocaleString(LOCALE, opts)}`;
}

export function unitSuffix(unit: string): string {
  return unit && unit !== "a.u." ? ` ${unit}` : "";
}
