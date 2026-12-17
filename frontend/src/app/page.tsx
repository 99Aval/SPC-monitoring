"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { analyze, getDatasets, type AnalyzeQuery } from "@/lib/api";
import type { Analysis, ChartKind, DatasetMeta, View } from "@/lib/types";
import { int } from "@/lib/format";
import { Topbar, WINDOWS } from "@/components/topbar";
import { MainChart, Overview } from "@/components/hero";
import { AlertsPanel, RiskPanel } from "@/components/insights";
import { Workbench } from "@/components/workbench";
import { TimelineDrawer, timelineCounts } from "@/components/timeline";
import { Method } from "@/components/method";
import { ChartDialog } from "@/components/chart-dialog";
import { cx } from "@/components/ui";

// Browser-side memory so a refresh resumes the same simulated stream and layout.
const LIVE_TOKEN = "spc-live-token";
const LIVE_ON = "spc-live-on";
const VIEW_KEY = "spc-view";
const VIEWS: View[] = ["all", "mean", "variation", "forecast"];
function remember(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: the page still works, it just starts fresh after a refresh */
  }
}
function recall(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function liveToken(fresh = false): string {
  const saved = recall(LIVE_TOKEN);
  if (!fresh && saved && /^[0-9a-f]{32}$/.test(saved)) return saved;
  const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) => v.toString(16).padStart(2, "0")).join("");
  remember(LIVE_TOKEN, token);
  return token;
}
function defaultQuery(meta: DatasetMeta): AnalyzeQuery {
  return {
    dataset: meta.id,
    param: meta.default_param,
    group: "",
    window: meta.rows && meta.rows > 8000 ? 5000 : 2000,
    subgroup: 5,
  };
}

function queryFromUrl(list: DatasetMeta[]): AnalyzeQuery {
  const fallback = list.find((d) => d.available) ?? list[0];
  const url = new URLSearchParams(window.location.search);
  const meta = list.find((d) => d.id === url.get("dataset") && d.available) ?? fallback;
  const q = defaultQuery(meta);
  const param = url.get("param");
  if (param && meta.params.some((p) => p.key === param)) q.param = param;
  const group = url.get("group");
  if (group && meta.groups_values.includes(group)) q.group = group;
  const win = Number(url.get("window"));
  if (WINDOWS.some((w) => w.value === win)) q.window = win;
  const sub = Number(url.get("subgroup"));
  if (sub >= 2 && sub <= 10) q.subgroup = sub;
  return q;
}

function syncUrl(q: AnalyzeQuery) {
  const url = new URLSearchParams({
    dataset: q.dataset,
    param: q.param,
    window: String(q.window),
    subgroup: String(q.subgroup),
  });
  if (q.group) url.set("group", q.group);
  window.history.replaceState(null, "", `?${url}`);
}

export default function Dashboard() {
  const [datasets, setDatasets] = useState<DatasetMeta[] | null>(null);
  const [query, setQuery] = useState<AnalyzeQuery | null>(null);
  const [data, setData] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [view, setView] = useState<View>("all");
  const [expanded, setExpanded] = useState<ChartKind | null>(null);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [session, setSession] = useState<string | null>(null);
  const [injecting, setInjecting] = useState(false);
  const pending = useRef<AnalyzeQuery | null>(null);

  const loadDatasets = useCallback(() => {
    const ctrl = new AbortController();
    getDatasets(ctrl.signal)
      .then((list) => {
        setDatasets(list);
        if (!list.some((d) => d.available)) {
          setError("No dataset files were found. Check that the Datasets folder is mounted at DATA_DIR.");
          setLoading(false);
          return;
        }
        // Restore the saved stream and tab together with the query, so the first request already uses them.
        if (recall(LIVE_ON) === "1") setSession(liveToken());
        const saved = recall(VIEW_KEY) as View | null;
        if (saved && VIEWS.includes(saved)) setView(saved);
        setQuery(queryFromUrl(list));
      })
      .catch((e: Error) => {
        if (e.name === "AbortError") return;
        setError(`The dataset list could not be loaded. ${e.message}`);
        setLoading(false);
      });
    return () => ctrl.abort();
  }, []);

  useEffect(() => loadDatasets(), [loadDatasets]);

  useEffect(() => {
    if (!query) return;
    syncUrl(query);
    const ctrl = new AbortController();
    let timer: number | undefined;
    const refresh = async () => {
      const inject = pending.current === query;
      pending.current = null;
      try {
        const result = await analyze(query, ctrl.signal, session, inject);
        if (ctrl.signal.aborted) return;
        setData(result);
        setUpdatedAt(new Date());
        setError(null);
      } catch (e) {
        if (ctrl.signal.aborted) return;
        setError(`Analysis failed. ${(e as Error).message}`);
        if (session) setData(null);
      } finally {
        if (!ctrl.signal.aborted) {
          setLoading(false);
          setInjecting(false);
          if (session) timer = window.setTimeout(refresh, 1000);
        }
      }
    };
    void refresh();
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [query, nonce, session]);

  useEffect(() => {
    const onFs = () => {
      const on = Boolean(document.fullscreenElement);
      setPresenting(on);
      document.documentElement.classList.toggle("present", on);
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const togglePresent = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {
        // Fullscreen refused (e.g. iframe): fall back to the larger type scale only.
        setPresenting((on) => {
          document.documentElement.classList.toggle("present", !on);
          return !on;
        });
      });
    }
  }, []);

  const beginUpdate = () => {
    setLoading(true);
    setError(null);
  };

  const retry = () => {
    beginUpdate();
    if (query) setNonce((n) => n + 1);
    else loadDatasets();
  };

  const onDataset = (id: string) => {
    const meta = datasets?.find((d) => d.id === id);
    if (meta) {
      beginUpdate();
      setData(null);
      setQuery(defaultQuery(meta));
    }
  };

  const meta = datasets?.find((d) => d.id === query?.dataset);
  const status = loading
    ? "Computing charts and model…"
    : data && updatedAt
      ? `${int(data.summary.rows)} records analysed at ${updatedAt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
      : "";
  const updated = updatedAt?.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) ?? "";

  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-surface px-3 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to dashboard
      </a>
      <Topbar
        datasets={datasets}
        query={query}
        loading={loading}
        status={status}
        updated={updated}
        presenting={presenting}
        live={Boolean(session)}
        anomaly={data?.live?.anomaly ?? null}
        canInject={Boolean(data?.live) && !injecting && !loading && !error}
        onToggle={() => {
          beginUpdate();
          setData(null);
          setUpdatedAt(null);
          remember(LIVE_ON, session ? "0" : "1");
          setSession(session ? null : liveToken());
        }}
        timeline={data ? { ...timelineCounts(data), open: timelineOpen } : null}
        onTimeline={() => setTimelineOpen((o) => !o)}
        onNewRun={() => {
          beginUpdate();
          setData(null);
          setUpdatedAt(null);
          setSession(liveToken(true));
        }}
        onInject={() => {
          pending.current = query;
          setInjecting(true);
        }}
        onDataset={onDataset}
        onChange={(patch) => {
          beginUpdate();
          setQuery((q) => (q ? { ...q, ...patch } : q));
        }}
        onRefresh={retry}
        onPresent={togglePresent}
      />

      <main id="main" className="mx-auto max-w-[1600px] px-5 pb-16 lg:px-8" aria-busy={loading}>
        {error && (
          <div role="alert" className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-ooc/50 bg-ooc/10 px-5 py-4">
            <p className="text-ink">{error}</p>
            <button
              type="button"
              onClick={retry}
              className="h-8 rounded-full border border-line-strong bg-surface px-3 text-[13px] hover:border-ink-2"
            >
              Try again
            </button>
          </div>
        )}

        {!data && loading && <Skeleton />}

        {data && (
          <div className={cx("transition-opacity duration-200", loading && "opacity-60")}>
            <Overview data={data} />
            <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
              <div className="flex min-w-0 flex-col gap-4">
                <AlertsPanel alerts={data.alerts} />
                <MainChart data={data} onExpand={setExpanded} />
              </div>
              <RiskPanel p={data.prediction} />
            </div>
            <Workbench
              data={data}
              view={view}
              onView={(v) => {
                remember(VIEW_KEY, v);
                setView(v);
              }}
              onExpand={setExpanded}
            />
            <Method meta={meta} />
          </div>
        )}

        <footer className="mt-10 flex flex-wrap items-start justify-between gap-6 border-t border-line pt-5 text-xs text-muted">
          <p className="max-w-[80ch]">
            Academic prototype by Team Nova, RVCE. Predictions are advisory and have not been validated against EMMVEE
            production data.
          </p>
          <a href="/lab" className="text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">
            Diagnostics lab
          </a>
          <a href="/docs" className="text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">
            API reference
          </a>
        </footer>
      </main>

      <ChartDialog kind={expanded} data={data} onClose={() => setExpanded(null)} />
      <TimelineDrawer data={data} open={timelineOpen && Boolean(data)} onClose={() => setTimelineOpen(false)} />
    </>
  );
}

function Skeleton() {
  return (
    <div className="pt-8" aria-hidden>
      <div className="h-3 w-56 rounded bg-surface-2" />
      <div className="mt-3 h-7 w-64 rounded bg-surface-2" />
      <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-3 lg:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-24 bg-surface px-5 py-4">
            <div className="h-3 w-20 rounded bg-surface-2" />
            <div className="mt-3 h-6 w-16 rounded bg-surface-2" />
          </div>
        ))}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="h-64 rounded-2xl border border-line bg-surface" />
        <div className="h-64 rounded-2xl border border-line bg-surface" />
      </div>
      <div className="mt-5 h-[420px] rounded-2xl border border-line bg-surface" />
    </div>
  );
}
