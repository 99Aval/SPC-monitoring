import { CHARTS } from "@/lib/charts";
import { int } from "@/lib/format";
import type { DatasetMeta } from "@/lib/types";

const ORDER = ["individuals", "moving_range", "xbar", "r", "s", "ewma", "cusum", "pchart", "trend"] as const;

export function Method({ meta }: { meta: DatasetMeta | undefined }) {
  return (
    <details className="group mt-10 rounded-2xl border border-line bg-surface shadow-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 [&::-webkit-details-marker]:hidden">
        <div>
          <h2 className="text-[15px] font-semibold">Method and model</h2>
          <p className="mt-0.5 text-xs text-muted">Control-limit formulas, dataset source and risk-model notes</p>
        </div>
        <span className="shrink-0 text-xs text-muted">
          <span className="group-open:hidden">Expand</span>
          <span className="hidden group-open:inline">Collapse</span>
        </span>
      </summary>

      <div className="grid gap-8 border-t border-line p-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <caption className="sr-only">Control chart formulas</caption>
            <thead>
              <tr className="border-b border-line-strong text-xs text-muted">
                <th scope="col" className="py-2 pr-4 font-normal">
                  Chart
                </th>
                <th scope="col" className="py-2 pr-4 font-normal">
                  Limits
                </th>
                <th scope="col" className="py-2 font-normal">
                  Detects
                </th>
              </tr>
            </thead>
            <tbody>
              {ORDER.map((k) => (
                <tr key={k} className="border-b border-line align-top last:border-0">
                  <th scope="row" className="whitespace-nowrap py-2.5 pr-4 text-[13px] font-medium">
                    {CHARTS[k].title}
                  </th>
                  <td className="whitespace-nowrap py-2.5 pr-4 text-[13px] text-ink-2">{CHARTS[k].formula}</td>
                  <td className="py-2.5 text-[13px] text-ink-2">{CHARTS[k].watches}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-6 text-[13px]">
          {meta && (
            <div>
              <h3 className="text-sm font-semibold">{meta.name}</h3>
              <p className="mt-1 text-ink-2">{meta.description}</p>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5">
                <dt className="text-muted">Source records</dt>
                <dd className="tabular-nums">{int(meta.rows)}</dd>
                <dt className="text-muted">Outcome</dt>
                <dd>{meta.outcome_label}</dd>
                <dt className="text-muted">Parameters</dt>
                <dd>{meta.params.length} monitored</dd>
                <dt className="text-muted">Source</dt>
                <dd className="break-all text-ink-2">{meta.source}</dd>
              </dl>
            </div>
          )}
          <div>
            <h3 className="text-sm font-semibold">Risk model</h3>
            <p className="mt-1 text-ink-2">
              Stored data uses logistic regression with a chronological split, usually 75/25, and averages the latest 30 scores.
              Live risk uses the simulator schedule and source outcome rate over the next 30 records. Risk is elevated from 1.25×
              baseline and high from 2×.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Process health</h3>
            <p className="mt-1 text-ink-2">
              100 × (1 − 0.8 × defect rate) × (1 − 0.5 × share of points outside limits across eight charts). An EWMA or
              CUSUM signal on the latest record takes off 10 points each. Excellent from 85, stable from 70, watch from 50.
            </p>
          </div>
        </div>
      </div>
    </details>
  );
}
