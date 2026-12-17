"use client";

import { useEffect, useRef, useState } from "react";
import type { EChartsOption } from "echarts";
import { Panel, cx } from "@/components/ui";
import { useTheme } from "@/components/theme";
import { echarts } from "@/components/echarts-core";
import { API_BASE } from "@/lib/api";
import { num, pct } from "@/lib/format";

const button = "rounded-full border border-line-strong px-4 py-2 text-sm font-medium hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-series disabled:cursor-not-allowed disabled:opacity-45";
const primary = cx(button, "border-series/50 bg-series/10 text-ink");

type Check = { name: string; unit: string; cost: number; noise: number; bits: number; value: number };
type Trial = {
  id: string;
  step_seconds: number;
  trace: { primary: number[]; expected: number[]; residual: number[]; command: number[] };
  alarm: number | null;
  diagnosis: {
    decision: string;
    recommended: string | null;
    reading: number | null;
    outside_bank: boolean;
    best_residual: number;
    checks: Check[];
    hypotheses: { name: string; weight: number }[];
  };
  used: string | null;
  truth: { case: string; onset: number } | null;
};

type ThermalBenchmark = {
  tau: number;
  gain: number;
  decay: number;
  residual_limit: number;
  rows: { policy: string; nominal_runs: number; fault_runs: number; false_alarms: number;
    early_alarms: number; detected: number; median_delay: number | null; correct: number | null;
    known: number | null; abstained: number | null; unknown_rejected: number | null; checks: number; probe_uses: number; power_uses: number; cost: number }[];
};

type WebResult = {
  time: number[];
  speed: number[];
  upstream: number[];
  downstream: number[];
  clock: (number | null)[];
  aligned: (number | null)[];
  spacing: number;
  clock_rmse: number;
  encoder_rmse: number;
  common_samples: number;
  segments: { position: number; upstream: number; actual: number; clock: number; encoder: number }[];
};

type Curve = { voltage: number[]; current: number[]; vmp: number; imp: number; pmax: number };

type InspectionResult = {
  example: { size: number; total_bad: number; limit: number;
    policies: { policy: string; found: number; tested: number; missed: number; indices: number[] }[];
    units: { index: number; batch: number; risk: number }[];
    tested_power: Record<string, number> };
  benchmark: { lots: number; total_bad: number; policies: { policy: string; found: number; tested: number }[] };
};

async function call<T>(path: string, method = "GET"): Promise<T> {
  const res = await fetch(`${API_BASE}/api/lab/${path}`, { method, cache: "no-store" });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(typeof body?.detail === "string" ? body.detail : `Request failed (${res.status}).`);
  }
  return res.json();
}

function useRequest() {
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The experiment could not be completed.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}

type Series = { name: string; values: (number | null)[]; color: "series" | "warn" | "series2" | "ooc"; dashed?: boolean };

function Trace({ time, series, unit, label, xTitle = "Elapsed time (s)" }: { time: number[]; series: Series[]; unit: string; label: string; xTitle?: string }) {
  const { palette } = useTheme();
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!el.current || !palette) return;
    const chart = echarts.init(el.current, null, { renderer: "canvas" });
    const text = { color: palette.muted };
    const option: EChartsOption = {
      animation: false,
      aria: { enabled: true, description: label },
      tooltip: { trigger: "axis", confine: true, valueFormatter: (value) => typeof value === "number" ? num(value, 3) : "—" },
      legend: { top: 0, textStyle: text },
      grid: { left: 58, right: 20, top: 51, bottom: 45 },
      xAxis: { type: "value", splitLine: { lineStyle: { color: palette.line } }, name: xTitle, nameLocation: "center", nameGap: 27, nameTextStyle: text, axisLabel: text },
      yAxis: { type: "value", scale: true, name: unit, nameTextStyle: text, axisLabel: text, splitLine: { lineStyle: { color: palette.line } } },
      series: series.map((s) => ({
        name: s.name, type: "line", symbol: "none", color: palette[s.color],
        data: time.map((t, i) => [t, s.values[i]]),
        lineStyle: { type: s.dashed ? "dashed" : "solid", width: 2 },
      })),
    };
    chart.setOption(option);
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el.current);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [label, palette, series, time, unit, xTitle]);
  return <div ref={el} role="img" aria-label={label} className="h-72 w-full min-w-0 overflow-hidden sm:h-80" />;
}

function Table({ headers, rows }: { headers: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm tabular-nums">
        <thead className="text-xs text-muted"><tr>{headers.map((h) => <th key={h} scope="col" className="border-b border-line px-3 py-2">{h}</th>)}</tr></thead>
        <tbody>{rows.map(([name, ...values]) => (
          <tr key={name} className="border-b border-line last:border-0">
            <th scope="row" className="px-3 py-2.5 font-medium">{name}</th>
            {values.map((value, i) => <td key={headers[i + 1]} className="px-3 py-2.5 text-ink-2">{value}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function ErrorText({ error }: { error: string }) {
  return error && <p role="alert" className="rounded-xl border border-ooc/40 bg-ooc/10 p-3 text-sm text-ooc">{error}</p>;
}

function TrialCard({ trial, label, busy, onCheck, onReveal }: {
  trial: Trial; label: string; busy: boolean; onCheck: (name: string) => void; onReveal: () => void;
}) {
  const d = trial.diagnosis;
  const picked = d.checks.find((c) => c.name === trial.used);
  return (
    <Panel className="min-w-0 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h3 className="font-semibold">{label}</h3><p className="mt-1 text-xs text-muted">{trial.alarm === null ? "Observer threshold stayed clear" : `First observer alarm at ${num(trial.alarm * trial.step_seconds, 1)} s`}</p></div>
        <span className={cx("rounded-full px-3 py-1 text-xs", d.decision === "Inconclusive" ? "bg-warn/15 text-warn" : "bg-series/15 text-series")}>{d.decision}</span>
      </div>
      <Trace label={`${label} temperature and nominal model in degrees Celsius`} time={trial.trace.primary.map((_, i) => i * trial.step_seconds)} unit="°C" series={[
        { name: "Primary sensor", values: trial.trace.primary, color: "series" },
        { name: "Nominal model", values: trial.trace.expected, color: "warn", dashed: true },
      ]} />
      <details className="mb-4 rounded-xl border border-line px-3 py-2 text-sm">
        <summary className="cursor-pointer text-ink-2">Residual and actuator command</summary>
        <Trace label={`${label} temperature residual`} time={trial.trace.residual.map((_, i) => i * trial.step_seconds)} unit="°C" series={[
          { name: "Measured minus nominal", values: trial.trace.residual, color: "warn" },
        ]} />
        <Trace label={`${label} commanded heater power`} time={trial.trace.command.map((_, i) => i * trial.step_seconds)} unit="W" series={[
          { name: "Commanded power", values: trial.trace.command, color: "series2" },
        ]} />
      </details>
      <p className="text-xs font-medium text-muted">Relative support among modeled hypotheses</p>
      <div className="mt-2 space-y-2.5">
        {d.hypotheses.map((h) => (
          <div key={h.name}>
            <div className="flex justify-between gap-2 text-sm"><span>{h.name}</span><span className="tabular-nums">{pct(h.weight)}</span></div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-series" style={{ width: `${h.weight * 100}%` }} /></div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">Best fit residual {num(d.best_residual, 2)} °C RMS. {d.outside_bank ? "Observed evidence falls outside the model bank." : "Diagnosis requires at least 80% relative support."}</p>
      <div className="mt-5 border-t border-line pt-4">
        <h4 className="text-sm font-semibold">One optional measurement</h4>
        {picked ? <p className="mt-2 text-sm" role="status">{picked.name} measured <strong>{num(d.reading ?? 0, 2)} {picked.unit}</strong>. Budget spent.</p> :
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {d.checks.map((check) => (
              <button className={cx(button, "rounded-xl text-left", check.name === d.recommended && "border-series bg-series/10")}
                disabled={busy || !!trial.truth} type="button" key={check.name} onClick={() => onCheck(check.name)}>
                <span className="block">{check.name}{check.name === d.recommended && " · suggested"}</span>
                <span className="text-xs text-muted">{num(check.bits, 2)} bits expected · cost {check.cost}<br />Noise σ {num(check.noise, 2)} {check.unit}</span>
              </button>
            ))}
          </div>}
        {trial.truth ? <p className="mt-4 rounded-lg bg-surface-2 p-3 text-sm" role="status"><strong>Ground truth:</strong> {trial.truth.case}. {trial.truth.case !== "Normal" && `Scenario starts at ${num(trial.truth.onset * trial.step_seconds, 1)} s.`}</p> :
          <button className={cx(button, "mt-4")} type="button" disabled={busy} onClick={onReveal}>Reveal ground truth</button>}
      </div>
    </Panel>
  );
}

function Thermal() {
  const [trials, setTrials] = useState<Trial[]>([]);
  const [bench, setBench] = useState<ThermalBenchmark>();
  const request = useRequest();
  const [mode, setMode] = useState<"pair" | "blind">("pair");
  function start(next: "pair" | "blind") {
    void request.run(async () => {
      setTrials(await call<Trial[]>(`thermal?mode=${next}`, "POST"));
      setMode(next);
    });
  }
  function update(id: string, action: string) {
    void request.run(async () => {
      const result = await call<Trial>(`thermal/${id}/${action}`, "POST");
      setTrials((items) => items.map((t) => t.id === id ? result : t));
    });
  }
  return (
    <div className="space-y-4">
      <Panel className="p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Can one more measurement identify the fault?</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">Start with two identical primary temperature traces. One chamber really heats up. The other has a biased sensor. Choose a reference probe or power reading for each run, then reveal the simulated cause.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className={primary} type="button" disabled={request.busy} onClick={() => start("pair")}>Start matched pair</button>
          <button className={button} type="button" disabled={request.busy} onClick={() => start("blind")}>Start random blind run</button>
        </div>
      </Panel>
      <ErrorText error={request.error} />
      {request.busy && <p className="text-sm text-muted" role="status">Running experiment…</p>}
      {trials.length > 0 && <>
        {mode === "pair" && trials.length === 2 && <p className="text-sm text-muted">
          Maximum difference between primary traces <strong className="text-ink">{num(Math.max(...trials[0].trace.primary.map((x, i) => Math.abs(x - trials[1].trace.primary[i]))), 6)} °C</strong>
        </p>}
        <div className={cx("grid gap-4", trials.length === 2 && "lg:grid-cols-2")}>
          {trials.map((trial, i) => <TrialCard key={trial.id} trial={trial} label={`Run ${String.fromCharCode(65 + i)}`} busy={request.busy}
            onReveal={() => update(trial.id, "reveal")} onCheck={(name) => update(trial.id, `check?check=${encodeURIComponent(name)}`)} />)}
        </div>
      </>}
      <Panel className="p-5">
        <h3 className="font-semibold">Held-out simulation benchmark</h3>
        <p className="mt-1 max-w-3xl text-sm text-muted">The model fits nominal power steps first. Separate runs set the alarm limits, then 100 new runs compare raw alarms, passive diagnosis, fixed measurements and adaptive selection.</p>
        <button className={cx(button, "mt-3")} type="button" disabled={request.busy} onClick={() => void request.run(async () => setBench(await call<ThermalBenchmark>("thermal/benchmark")))}>Run benchmark</button>
        {bench && <div className="mt-4">
          <p className="mb-3 text-sm text-ink-2">Fitted thermal time constant {num(bench.tau, 2)} s. Model T[k+1] = aT[k] + (1−a)Ambient[k] + bPower[k], with a = {num(bench.decay, 4)} and b = {num(bench.gain, 4)} °C/W per step.</p>
          <Table headers={["Policy", "Nominal alarms", "Premature alarms", "Faults detected", "Median delay", "Correct known faults", "Known abstentions", "Unmodeled abstentions", "Probe / power", "Total cost"]}
            rows={bench.rows.map((r) => [r.policy, `${r.false_alarms}/${r.nominal_runs}`, r.early_alarms, `${r.detected}/${r.fault_runs}`, r.median_delay === null ? "—" : `${num(r.median_delay, 1)} s`,
              r.correct === null ? "—" : `${r.correct}/${r.known}`, r.abstained ?? "—", r.unknown_rejected === null ? "—" : `${r.unknown_rejected}/20`, `${r.probe_uses} / ${r.power_uses}`, r.cost])} />
          <p className="mt-2 text-xs text-muted">Delay describes alarm timing. Fault classification uses a complete run and optional final reading. The raw forecast is a local linear comparator. Each detector targets the same nominal false-alarm quantile on separate calibration runs.</p>
        </div>}
      </Panel>
    </div>
  );
}

function WebTracing() {
  const [result, setResult] = useState<WebResult>();
  const [variable, setVariable] = useState(true);
  const [seed, setSeed] = useState(16);
  const request = useRequest();
  return <div className="space-y-4">
    <Panel className="p-5 sm:p-6">
      <h2 className="text-xl font-semibold">Follow the same material through two stations</h2>
      <p className="mt-2 max-w-3xl text-sm text-muted">See how a change in web speed shifts the downstream arrival of a coating disturbance. Compare a fixed clock delay with matching by encoder distance.</p>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={variable} onChange={(e) => setVariable(e.target.checked)} className="accent-series" /> Variable web speed</label>
        <label className="flex items-center gap-2 text-sm">Seed <input type="number" min={0} max={100000} value={seed} onChange={(e) => setSeed(Number(e.target.value))} className="w-24 rounded-lg border border-line bg-surface px-2 py-1" /></label>
        <button className={primary} type="button" disabled={request.busy || !Number.isInteger(seed) || seed < 0 || seed > 100000} onClick={() => void request.run(async () => setResult(await call<WebResult>(`web?seed=${seed}&variable=${variable}`)))}>Trace material</button>
      </div>
    </Panel>
    <ErrorText error={request.error} />
    {result && <Panel className="p-5">
      <h3 className="font-semibold">Downstream alignment</h3>
      <Trace time={result.time} label="Downstream coating signal compared with time and encoder alignment" unit="Coating signal (a.u.)" series={[
        { name: "Measured downstream", values: result.downstream, color: "series" },
        { name: "Encoder alignment", values: result.aligned, color: "series2", dashed: true },
        { name: "Fixed time delay", values: result.clock, color: "warn", dashed: true },
      ]} />
      <div className="mb-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <span>Station spacing <strong>{result.spacing} m</strong></span>
        <span>Fixed-time RMSE <strong>{num(result.clock_rmse, 3)}</strong></span>
        <span>Encoder RMSE <strong>{num(result.encoder_rmse, 3)}</strong></span>
        <span>Common comparison samples <strong>{result.common_samples}</strong></span>
      </div>
      <Table headers={["Material position", "Upstream appearance", "True arrival", "Fixed-time estimate", "Encoder-aligned estimate"]}
        rows={result.segments.map((x) => [`${num(x.position, 2)} m`, ...[x.upstream, x.actual, x.clock, x.encoder].map((t) => `${num(t, 2)} s`)])} />
      <details className="mt-4 rounded-xl border border-line px-3 py-2">
        <summary className="cursor-pointer text-sm text-ink-2">Line speed during the run</summary>
        <Trace time={result.time} label="Web speed in metres per second" unit="m/s" series={[
          { name: "Web speed", values: result.speed, color: "series" },
        ]} />
      </details>
      <p className="mt-3 text-xs text-muted">Encoder alignment uses position matching rather than elapsed time. The arrival times score alignment after the observed encoder trace is available.</p>
    </Panel>}
  </div>;
}

function Inspection() {
  const [budget, setBudget] = useState(24);
  const [data, setData] = useState<InspectionResult>();
  const [policy, setPolicy] = useState(2);
  const [seed, setSeed] = useState(105);
  const request = useRequest();
  const [experimentSeed, setExperimentSeed] = useState<number | null>(null);
  const [curve, setCurve] = useState<{unit: number; trace: Curve}>();
  const model = data?.example.policies[policy];
  function inspect(unit: number) {
    if (experimentSeed === null || !model) return;
    void request.run(async () => setCurve({unit, trace: await call<Curve>(
      `inspection/curve?seed=${experimentSeed}&budget=${model.tested}&policy=${policy}&unit=${unit}`
    )}));
  }
  const tested = new Set(model?.indices);
  return <div className="space-y-4">
    <Panel className="p-5 sm:p-6">
      <h2 className="text-xl font-semibold">Which cells deserve scarce I–V tests?</h2>
      <p className="mt-2 max-w-3xl text-sm text-muted">Allocate the same electrical test budget to each policy. Compare random sampling, highest predicted risk and a policy that updates the estimated risk of every remaining cell in a batch after each test.</p>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm">Tests per lot <input className="accent-series" type="range" min={8} max={72} step={4} onChange={(e) => setBudget(Number(e.target.value))} value={budget} /><output>{budget}</output></label>
        <label className="flex items-center gap-2 text-sm">Seed <input type="number" min={0} max={100000} value={seed} onChange={(e) => setSeed(Number(e.target.value))} className="w-24 rounded-lg border border-line bg-surface px-2 py-1" /></label>
        <button className={primary} type="button" disabled={request.busy || !Number.isInteger(seed) || seed < 0 || seed > 100000} onClick={() => void request.run(async () => {
          setData(await call<InspectionResult>(`inspection?seed=${seed}&budget=${budget}`));
          setExperimentSeed(seed);
          setCurve(undefined);
        })}>Compare policies</button>
      </div>
    </Panel>
    <ErrorText error={request.error} />
    {data && <div className="grid gap-4 lg:grid-cols-2">
      <Panel className="min-w-0 p-5">
        <h3 className="font-semibold">Example lot · {data.example.size} units</h3>
        <p className="mt-1 text-xs text-muted">The evaluator knows {data.example.total_bad} units fall below {data.example.limit} W at the synthetic maximum-power point.</p>
        <Table headers={["Policy", "Tested", "Fails found", "Fails missed"]} rows={data.example.policies.map((p) => [p.policy,p.tested,p.found,p.missed])} />
        <label className="mt-4 block text-sm">Selection map <select className="ml-2 rounded-lg border border-line bg-surface px-2 py-1" value={policy} disabled={request.busy} onChange={(e) => { setPolicy(Number(e.target.value)); setCurve(undefined); }}>
          {data.example.policies.map((p,i) => <option key={p.policy} value={i}>{p.policy}</option>)}
        </select></label>
        <div className="mt-3 grid grid-cols-12 gap-1.5 sm:grid-cols-[repeat(30,minmax(0,1fr))]" aria-label="Units selected for electrical testing">
          {data.example.units.map((u) => {
            const power = tested.has(u.index) ? data.example.tested_power[u.index] : undefined;
            const label = `Unit ${u.index+1}, batch ${u.batch}, prior risk ${pct(u.risk)}`;
            return power === undefined
              ? <span key={u.index} title={`${label}, untested`} className="aspect-square rounded-sm bg-surface-2" />
              : <button key={u.index} title={`${label}, tested ${num(power, 3)} W`} aria-label={`View I–V curve for unit ${u.index + 1}`}
                  type="button" disabled={request.busy} onClick={() => inspect(u.index)} aria-pressed={curve?.unit === u.index}
                  className={cx("aspect-square rounded-sm focus-visible:outline-2 focus-visible:outline-ink", power < data.example.limit ? "bg-ooc" : "bg-series", curve?.unit === u.index && "ring-2 ring-ink ring-offset-1 ring-offset-surface")} />;

          })}
        </div>
        <p className="mt-2 text-xs text-muted">Gray untested · green pass · red fail. Select a tested unit to inspect its I–V curve.</p>
        {curve && <div className="mt-4 border-t border-line pt-4">
          <h4 className="text-sm font-semibold">Unit {curve.unit + 1} · synthetic I–V sweep</h4>
          <Trace time={curve.trace.voltage} xTitle="Voltage (V)" label="Measured current versus voltage for the selected unit" unit="Current (A)" series={[
            { name: "Current", values: curve.trace.current, color: "series" },
          ]} />
          <p className="text-xs text-muted">Maximum power <strong className="text-ink">{num(curve.trace.pmax, 3)} W</strong> at {num(curve.trace.vmp, 3)} V and {num(curve.trace.imp, 3)} A.</p>
        </div>}
      </Panel>
      <Panel className="min-w-0 p-5">
        <h3 className="font-semibold">Held-out lots · {data.benchmark.lots}</h3>
        <p className="mt-1 text-xs text-muted">All policies receive the same budget. Results count unique failed units found across lots.</p>
        <Table headers={["Policy", "Tests", "Failures found", "Recall"]} rows={data.benchmark.policies.map((p) => [p.policy,p.tested,p.found,pct(p.found/data.benchmark.total_bad)])} />
        <p className="mt-3 text-sm text-muted">Initial risks come from a classifier fitted on separate synthetic lots. Each paid result updates a distribution over the batch risk adjustment, and the adaptive policy gives some weight to uncertainty.</p>
      </Panel>
    </div>}
  </div>;
}

const tabs = ["Thermal diagnosis", "Web tracing", "Electrical inspection"] as const;
export default function LabPage() {
  const [tab, setTab] = useState<(typeof tabs)[number]>(tabs[0]);
  const { theme, toggle } = useTheme();
  return <main className="mx-auto max-w-[1480px] px-4 pb-12 sm:px-6">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-4">
      <a className="text-sm font-semibold text-series hover:underline" href="/">Back to SolarSPC-ML</a>
      <button className={button} type="button" onClick={toggle}>{theme === "dark" ? "Light mode" : "Dark mode"}</button>
    </header>
    <div className="pb-5 pt-7 sm:pt-10">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Diagnostics lab</h1>
      <p className="mt-2 max-w-3xl text-sm text-muted">Three experiments with synthetic process and inspection data. Run them independently of the stored and live SPC dashboard.</p>
    </div>
    <nav className="mb-4 flex flex-wrap gap-2" aria-label="Lab experiments">
      {tabs.map((name) => <button className={tab === name ? primary : button} key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}
    </nav>
    <div hidden={tab !== tabs[0]}><Thermal /></div>
    <div hidden={tab !== tabs[1]}><WebTracing /></div>
    <div hidden={tab !== tabs[2]}><Inspection /></div>
  </main>;
}
