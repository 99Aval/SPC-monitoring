import { CHARTS } from "@/lib/charts";
import { int } from "@/lib/format";
import type { DatasetMeta } from "@/lib/types";

const ORDER = ["individuals", "moving_range", "xbar", "r", "ewma", "cusum", "pchart", "trend"] as const;

export function Method({ meta }: { meta: DatasetMeta | undefined }) {
  return (
    <section aria-labelledby="method-title" className="mt-16 border-t border-line pt-12">
      <h2 id="method-title" className="text-3xl font-semibold font-stretch-[118%]">
        How the numbers are made
      </h2>
      <p className="mt-2 max-w-[70ch] text-ink-2">
        Each filter change recomputes all eight charts and refits the model on the selected window. Source files are read
        from a read-only mount and never modified.
      </p>

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <caption className="sr-only">Control chart formulas</caption>
            <thead>
              <tr className="border-b border-line-strong text-muted">
                <th scope="col" className="py-2 pr-4 font-normal">Chart</th>
                <th scope="col" className="py-2 pr-4 font-normal">Limits</th>
                <th scope="col" className="py-2 font-normal">Detects</th>
              </tr>
            </thead>
            <tbody>
              {ORDER.map((k) => (
                <tr key={k} className="border-b border-line align-top">
                  <th scope="row" className="py-3 pr-4 font-medium whitespace-nowrap">{CHARTS[k].title}</th>
                  <td className="py-3 pr-4 whitespace-nowrap text-ink-2">{CHARTS[k].formula}</td>
                  <td className="py-3 text-ink-2">{CHARTS[k].watches}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-8">
          {meta && (
            <div>
              <h3 className="text-lg font-semibold">{meta.name}</h3>
              <p className="mt-1 text-ink-2">{meta.description}</p>
              <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
                <dt className="text-muted">Records</dt>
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
            <h3 className="text-lg font-semibold">Risk model</h3>
            <p className="mt-1 text-ink-2">
              Standardised logistic regression, trained on the first 75% of the window in time order and tested on the last 25%.
              Risk compares the latest 30 records with the window&apos;s own defect rate: low below 1.25×, elevated below 2×, high
              above that.
            </p>
          </div>
          <div>
            <h3 className="text-lg font-semibold">Process health</h3>
            <p className="mt-1 text-ink-2">
              100 × (1 − 0.8 × defect rate) × (1 − 0.5 × share of points outside limits across seven charts). A live EWMA or
              CUSUM signal on the latest record takes off 10 points each. Excellent from 85, stable from 70, watch from 50.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
