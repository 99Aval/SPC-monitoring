import { cap, humanize, int, num, pct } from "@/lib/format";
import type { Alert, Prediction, Severity } from "@/lib/types";
import { SeverityMark } from "./icons";
import { cx, Panel } from "./ui";

const LEVEL_TONE = {
  Low: "text-ok border-ok/30 bg-ok/10",
  Elevated: "text-warn border-warn/40 bg-warn/10",
  High: "text-ooc border-ooc/40 bg-ooc/10",
} as const;

const RISK_TEXT = { Low: "text-ok", Elevated: "text-warn", High: "text-ooc" } as const;

function RiskScale({ risk, base }: { risk: number; base: number }) {
  const max = Math.max(base * 2.6, risk * 1.15, 0.01);
  const at = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  const zones = [
    { from: 0, to: base * 1.25, label: "Low", cls: "bg-ok/20" },
    { from: base * 1.25, to: base * 2, label: "Elevated", cls: "bg-warn/30" },
    { from: base * 2, to: max, label: "High", cls: "bg-ooc/30" },
  ];
  return (
    <div className="mt-5" aria-hidden>
      <div className="relative h-2.5">
        <div className="absolute inset-0 overflow-hidden rounded-full">
          {zones.map((z) => (
            <span
              key={z.label}
              title={z.label}
              className={cx("absolute inset-y-0 border-r-2 border-surface last:border-r-0", z.cls)}
              style={{ left: at(z.from), width: at(z.to - z.from) }}
            />
          ))}
        </div>
        <span className="absolute -top-1 h-4 w-px bg-ink-2" style={{ left: at(base) }} />
        <span
          className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-ink"
          style={{ left: at(risk) }}
        />
      </div>
      <div className="relative mt-2 h-4 text-xs text-muted tabular-nums">
        <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: at(base) }}>
          baseline {pct(base)}
        </span>
        <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: at(base * 2) }}>
          2× baseline
        </span>
      </div>
    </div>
  );
}

function ScenarioOutcomes({ risk, horizon, forced }: { risk: number; horizon: number; forced: number }) {
  const outcomes = [
    { label: "Expected clear", share: 1 - risk, color: "bg-ok/80" },
    { label: "Expected positive", share: risk, color: "bg-ooc/80" },
  ];

  return (
    <section className="mt-6" aria-label="Expected live outcomes">
      <h3 className="text-[13px] font-medium">Expected outcomes over {horizon} records</h3>
      <dl className="mt-3 space-y-2.5">
        {outcomes.map(({ label, share, color }) => (
          <div key={label} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-[13px]">
            <dt className="text-ink-2">{label}</dt>
            <dd className="contents">
              <span className="relative h-2 rounded-full bg-surface-2" aria-hidden>
                <span className={cx("absolute inset-y-0 left-0 rounded-full", color)} style={{ width: `${100 * share}%` }} />
              </span>
              <span className="w-14 text-right text-muted tabular-nums">{pct(share)}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted">Scripted positive outcomes {forced} of {horizon}</p>
    </section>
  );
}

export function RiskPanel({ p }: { p: Prediction }) {
  if (!p.available) {
    return (
      <Panel className="self-start p-5" aria-labelledby="risk-title">
        <h2 id="risk-title" className="text-[15px] font-semibold">
          Predicted {p.outcome} risk
        </h2>
        <p className="mt-3 max-w-[60ch] text-sm text-ink-2">
          The model could not be fitted on this window ({p.reason}). Widen the window or choose all tools.
        </p>
      </Panel>
    );
  }

  const level = p.level!;
  const drivers = p.drivers ?? [];
  const maxImpact = Math.max(...drivers.map((d) => d.impact), 0.0001);
  const m = p.metrics;
  const ratio = p.base_rate ? (p.risk ?? 0) / p.base_rate : null;
  const scenario = p.mode === "scenario";

  return (
    <Panel className="flex flex-col self-start p-5" aria-labelledby="risk-title">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="risk-title" className="text-[15px] font-semibold">
            {scenario ? "Simulated" : "Predicted"} {p.outcome} risk
          </h2>
          <p className="mt-0.5 text-xs text-muted">{scenario ? `Next ${p.horizon} records` : "Latest 30 records"}</p>
        </div>
        <span className={cx("rounded-full border px-2.5 py-0.5 text-xs font-medium", LEVEL_TONE[level])}>{level}</span>
      </div>

      <div className="mt-4 flex items-baseline gap-3">
        <span className={cx("text-[34px] font-semibold leading-none tracking-[-0.03em] tabular-nums", RISK_TEXT[level])}>
          {num(p.risk_pct, 1)}%
        </span>
        <span className="text-xs text-muted tabular-nums">{ratio === null ? "Zero baseline" : `${num(ratio, 2)}× ${scenario ? "source" : "window"} baseline`}</span>
      </div>
      {Boolean(p.base_rate) && <RiskScale risk={p.risk ?? 0} base={p.base_rate ?? 0} />}
      {scenario && p.risk !== undefined && p.horizon !== undefined && p.forced_records !== undefined && (
        <ScenarioOutcomes risk={p.risk} horizon={p.horizon} forced={p.forced_records} />
      )}

      {m && <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4">
        {[
          { k: "ROC-AUC", v: m.roc_auc ?? "n/a" },
          { k: "Balanced acc.", v: m.balanced_accuracy !== null ? pct(m.balanced_accuracy) : "n/a" },
          { k: "Model skill", v: cap(p.skill ?? "") },
          { k: "Train / test", v: `${int(m.train)} / ${int(m.test)}` },
        ].map((f) => (
          <div key={f.k} className="bg-surface-2 px-3 py-2">
            <dt className="text-[11px] text-muted">{f.k}</dt>
            <dd className="mt-0.5 text-[13px] font-medium tabular-nums">{String(f.v)}</dd>
          </div>
        ))}
      </dl>}

      {drivers.length > 0 && (
        <>
          <h3 className="mt-6 text-[13px] font-medium">Drivers</h3>
          <ul className="mt-2.5 flex flex-col gap-2">
            {drivers.map((d) => {
              const w = `${(d.impact / maxImpact) * 50}%`;
              const up = d.direction === "increases";
              return (
                <li key={d.feature} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-[13px]">
                  <span className="truncate text-ink-2" title={d.feature}>
                    {humanize(d.feature)}
                  </span>
                  <span className="relative h-2 rounded-full bg-surface-2" aria-hidden>
                    <span className="absolute inset-y-[-2px] left-1/2 w-px bg-line-strong" />
                    <span
                      className={cx("absolute inset-y-0 rounded-full", up ? "left-1/2 bg-ooc/80" : "right-1/2 bg-ok/80")}
                      style={{ width: w }}
                    />
                  </span>
                  <span className="w-24 text-right text-[11px] text-muted tabular-nums">
                    {up ? "raises" : "lowers"} · {num(d.latest, 2)}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <div className="mt-6 border-l-2 border-series pl-3.5">
        <h3 className="text-[13px] font-medium">Action</h3>
        <p className="mt-0.5 text-sm text-ink">{p.recommendation}</p>
      </div>
      <p className="mt-4 text-[11px] text-muted">{p.note}</p>
    </Panel>
  );
}

const SEV_LABEL: Record<Severity, string> = { high: "High", medium: "Medium", low: "Low", ok: "Clear" };

export function AlertsPanel({ alerts }: { alerts: Alert[] }) {
  const active = alerts.filter((a) => a.severity !== "ok");
  return (
    <Panel className="flex flex-col p-5" aria-labelledby="alerts-title">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="alerts-title" className="text-[15px] font-semibold">
          Needs attention
        </h2>
        <span className="text-xs text-muted tabular-nums">{active.length ? `${active.length} active` : "none"}</span>
      </div>

      {active.length === 0 ? (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 py-5">
          <SeverityMark severity="ok" />
          <div>
            <p className="text-sm font-medium">No active signals</p>
            <p className="text-xs text-muted">No active warning from the dashboard rules.</p>
          </div>
        </div>
      ) : (
        <ol className="mt-2 flex flex-col">
          {active.map((a, i) => (
            <li
              key={`${a.title}-${i}`}
              className="grid grid-cols-[18px_minmax(0,1fr)] gap-3 border-t border-line py-3.5 first:border-t-0 first:pt-1"
            >
              <span className="mt-0.5">
                <SeverityMark severity={a.severity} />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <strong className="text-sm font-medium">{a.title}</strong>
                  <span className="text-[11px] text-muted">{SEV_LABEL[a.severity]}</span>
                </div>
                <p className="mt-0.5 text-xs text-ink-2 tabular-nums">{a.detail}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
