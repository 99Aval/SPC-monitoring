import { cap, humanize, int, num, pct, signed } from "@/lib/format";
import type { Alert, Analysis, Prediction, Severity } from "@/lib/types";
import { SeverityMark } from "./icons";
import { cx, Panel } from "./ui";

const LEVEL_TONE = {
  Low: "text-ok",
  Elevated: "text-warn",
  High: "text-ooc",
} as const;

function RiskScale({ risk, base }: { risk: number; base: number }) {
  const max = Math.max(base * 2.6, risk * 1.15, 0.01);
  const at = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  const zones = [
    { from: 0, to: base * 1.25, label: "Low", cls: "bg-ok/25" },
    { from: base * 1.25, to: base * 2, label: "Elevated", cls: "bg-warn/30" },
    { from: base * 2, to: max, label: "High", cls: "bg-ooc/30" },
  ];
  return (
    <div className="mt-6" aria-hidden>
      <div className="relative h-3">
        <div className="absolute inset-0 overflow-hidden rounded-[3px]">
          {zones.map((z) => (
            <span
              key={z.label}
              title={z.label}
              className={cx("absolute inset-y-0 border-r-2 border-surface last:border-r-0", z.cls)}
              style={{ left: at(z.from), width: at(z.to - z.from) }}
            />
          ))}
        </div>
        <span className="absolute -top-1 h-5 w-px bg-ink-2" style={{ left: at(base) }} />
        <span
          className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-ink"
          style={{ left: at(risk) }}
        />
      </div>
      <div className="relative mt-2 h-4 text-xs text-muted">
        <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: at(base) }}>
          Baseline {pct(base)}
        </span>
        <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: at(base * 2) }}>
          2× baseline
        </span>
      </div>
    </div>
  );
}

export function RiskPanel({ p }: { p: Prediction }) {
  if (!p.available) {
    return (
      <Panel className="p-6" aria-labelledby="risk-title">
        <h2 id="risk-title" className="text-xl font-semibold">
          {cap(p.outcome)} risk
        </h2>
        <p className="mt-3 max-w-[60ch] text-ink-2">
          The risk model could not be fitted on this window because the {p.reason}. Widen the analysis window or choose all tools.
        </p>
      </Panel>
    );
  }

  const level = p.level!;
  const drivers = p.drivers ?? [];
  const maxImpact = Math.max(...drivers.map((d) => d.impact), 0.0001);
  const m = p.metrics!;

  return (
    <Panel className="flex flex-col p-6" aria-labelledby="risk-title">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="risk-title" className="text-xl font-semibold">
            {cap(p.outcome)} risk
          </h2>
          <p className="text-sm text-muted">Mean predicted probability over the latest 30 records</p>
        </div>
        <span className={cx("rounded-full border border-current px-2.5 py-0.5 text-sm font-medium", LEVEL_TONE[level])}>{level}</span>
      </div>

      <div className="mt-5 flex items-baseline gap-3">
        <span className={cx("text-[3.5rem] leading-none font-semibold font-stretch-[72%] tabular-nums", LEVEL_TONE[level])}>
          {num(p.risk_pct, 1)}%
        </span>
        <span className="text-ink-2">
          {num((p.risk ?? 0) / (p.base_rate || 1), 2)}× the window baseline
        </span>
      </div>
      <RiskScale risk={p.risk ?? 0} base={p.base_rate ?? 0} />

      <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
        {[
          { k: "ROC-AUC", v: m.roc_auc ?? "n/a" },
          { k: "Balanced accuracy", v: m.balanced_accuracy !== null ? pct(m.balanced_accuracy) : "n/a" },
          { k: "Model skill", v: cap(p.skill ?? "") },
          { k: "Train / test", v: `${int(m.train)} / ${int(m.test)}` },
        ].map((f) => (
          <div key={f.k} className="bg-surface-2 px-3.5 py-2.5">
            <dt className="text-xs text-muted">{f.k}</dt>
            <dd className="mt-0.5 font-medium tabular-nums">{String(f.v)}</dd>
          </div>
        ))}
      </dl>

      <h3 className="mt-7 text-sm font-semibold">What drives the score</h3>
      <p className="text-xs text-muted">Standardised logistic coefficients, largest four</p>
      <ul className="mt-3 flex flex-col gap-2.5">
        {drivers.map((d) => {
          const w = `${(d.impact / maxImpact) * 50}%`;
          const up = d.direction === "increases";
          return (
            <li key={d.feature} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-sm">
              <span className="truncate text-ink-2" title={d.feature}>
                {humanize(d.feature)}
              </span>
              <span className="relative h-2.5 rounded-sm bg-surface-2" aria-hidden>
                <span className="absolute inset-y-[-3px] left-1/2 w-px bg-line-strong" />
                <span
                  className={cx("absolute inset-y-0 rounded-sm", up ? "left-1/2 bg-warn" : "right-1/2 bg-ok")}
                  style={{ width: w }}
                />
              </span>
              <span className="w-28 text-right text-xs text-muted tabular-nums">
                {up ? "Raises" : "Lowers"} risk
                <span className="block">
                  {num(d.latest, 2)} vs {num(d.mean, 2)}
                </span>
              </span>
            </li>
          );
        })}
      </ul>

      <div className="mt-7 border-l-2 border-series pl-4">
        <h3 className="text-sm font-semibold">Recommended action</h3>
        <p className="mt-1 max-w-[70ch] text-ink">{p.recommendation}</p>
      </div>
      <p className="mt-5 max-w-[80ch] text-xs text-muted">{p.note}</p>
    </Panel>
  );
}

const SEV_LABEL: Record<Severity, string> = { high: "High", medium: "Medium", low: "Low", ok: "Clear" };

function checks(data: Analysis): { label: string; result: string; pass: boolean }[] {
  const c = data.charts;
  const ewma = c.ewma.points[c.ewma.points.length - 1];
  const cus = c.cusum.points[c.cusum.points.length - 1];
  const pLast = c.pchart.points[c.pchart.points.length - 1];
  const recent = c.xbar.points.slice(-10);
  const recentOoc = recent.filter((pt) => pt.ooc).length;
  const pr = data.prediction;
  const slope = c.trend.slope_pct;
  return [
    { label: "EWMA, latest record", result: ewma?.ooc ? "Outside limits" : "Inside limits", pass: !ewma?.ooc },
    { label: "CUSUM, latest record", result: cus?.ooc ? "Beyond ±h" : `C⁺ ${num(cus?.cplus, 2)}, C⁻ ${num(cus?.cminus, 2)}`, pass: !cus?.ooc },
    { label: "p chart, latest bin", result: pLast ? `${pct(pLast.p)} vs UCL ${pct(pLast.ucl)}` : "–", pass: !pLast?.ooc },
    { label: "X̄, last 10 subgroups", result: `${recentOoc} outside limits`, pass: recentOoc === 0 },
    {
      label: "Predicted risk",
      result: pr.available ? `${pr.level}, ${num(pr.risk_pct, 1)}%` : "Model unavailable",
      pass: !pr.available || pr.level === "Low",
    },
    { label: "Trend slope", result: `${signed(slope, 3)}% per record`, pass: Math.abs(slope) < 0.05 },
  ];
}

export function AlertsPanel({ alerts, data }: { alerts: Alert[]; data: Analysis }) {
  const active = alerts.filter((a) => a.severity !== "ok").length;
  const list = checks(data);
  return (
    <Panel className="flex flex-col p-6" aria-labelledby="alerts-title">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="alerts-title" className="text-xl font-semibold">
          Alerts
        </h2>
        <span className="text-sm text-muted">{active ? `${active} active, most severe first` : "Nothing to act on"}</span>
      </div>
      <ol className="mt-4 flex flex-col">
        {alerts.map((a, i) => (
          <li key={`${a.title}-${i}`} className="grid grid-cols-[20px_1fr] gap-3 border-t border-line py-4 first:border-t-0 first:pt-2">
            <span className="mt-1">
              <SeverityMark severity={a.severity} />
            </span>
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <strong className="font-medium">{a.title}</strong>
                <span className="text-xs text-muted">{SEV_LABEL[a.severity]}</span>
              </div>
              <p className="mt-1 text-sm text-ink-2 tabular-nums">{a.detail}</p>
            </div>
          </li>
        ))}
      </ol>

      <h3 className="mt-6 text-sm font-semibold">Checks on the latest data</h3>
      <p className="text-xs text-muted">Each alert above comes from one of these rules</p>
      <ul className="mt-3 overflow-hidden rounded-lg border border-line">
        {list.map((ck) => (
          <li key={ck.label} className="flex items-center justify-between gap-4 border-t border-line bg-surface-2 px-3.5 py-2.5 text-sm first:border-t-0">
            <span className="flex items-center gap-2.5 text-ink-2">
              <SeverityMark severity={ck.pass ? "ok" : "medium"} />
              {ck.label}
            </span>
            <span className={cx("text-right tabular-nums", ck.pass ? "text-muted" : "text-warn")}>{ck.result}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
