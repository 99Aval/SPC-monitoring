export type Severity = "high" | "medium" | "low" | "ok";

export interface Param {
  key: string;
  label: string;
  unit: string;
}

export interface DatasetMeta {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  source: string;
  params: Param[];
  default_param: string;
  groups: { column: string; label: string } | null;
  outcome_label: string;
  bin_size: number;
  available: boolean;
  rows: number | null;
  groups_values: string[];
}

export interface Point {
  i: number;
  value: number;
  ooc: boolean;
}

export interface LimitChart {
  points: Point[];
  center: number;
  ucl: number;
  lcl: number;
  subgroup?: number;
}

export interface EwmaChart {
  points: (Point & { ucl: number; lcl: number })[];
  center: number;
  lambda: number;
  sigma: number;
}

export interface CusumChart {
  points: { i: number; cplus: number; cminus: number; ooc: boolean }[];
  center: number;
  k: number;
  h: number;
  target: number;
  sigma: number;
}

export interface PChart {
  points: {
    i: number;
    label: string;
    p: number;
    n: number;
    defects: number;
    center: number;
    ucl: number;
    lcl: number;
    ooc: boolean;
  }[];
  center: number;
  bin_size: number;
  total_defects: number;
  total_units: number;
}

export interface TrendChart {
  points: { i: number; value: number; fit: number }[];
  forecast: { i: number; value: number; ucl: number; lcl: number }[];
  slope: number;
  slope_pct: number;
  horizon: number;
  last: number;
}

export interface Charts {
  xbar: LimitChart;
  r: LimitChart;
  s: LimitChart;
  individuals: LimitChart;
  moving_range: LimitChart;
  ewma: EwmaChart;
  cusum: CusumChart;
  pchart: PChart;
  trend: TrendChart;
}

export interface Driver {
  feature: string;
  impact: number;
  direction: "increases" | "decreases";
  latest: number;
  mean: number;
}

export interface Prediction {
  mode?: "scenario";
  horizon?: number;
  forced_records?: number;
  available: boolean;
  outcome: string;
  reason?: string;
  risk?: number;
  risk_pct?: number;
  base_rate?: number;
  level?: "Low" | "Elevated" | "High";
  skill?: "weak" | "moderate" | "strong";
  metrics?: {
    samples: number;
    train: number;
    test: number;
    balanced_accuracy: number | null;
    roc_auc: number | null;
  };
  drivers?: Driver[];
  recommendation?: string;
  note?: string;
}

export interface Alert {
  severity: Severity;
  title: string;
  detail: string;
}

export type EventSeverity = Severity | "info";
export interface Trace {
  origin: "simulated" | "stored";
  /** utc: real instants shown in local time. source: naive CSV timestamps shown as written. null: the source has none. */
  clock: "utc" | "source" | null;
  id_label: string;
  ids: number[];
  ordered: boolean;
  times: number[] | null;
  future: { ids: number[] | null; times: number[] | null; step_ms: number | null };
}
export interface TimelineEvent {
  id: number | string;
  origin: "simulated" | "stored";
  run: string | null;
  kind: "signal" | "forecast" | "risk" | "injection";
  chart: ChartKind | null;
  param: string;
  param_label: string;
  severity: EventSeverity;
  title: string;
  detail: string;
  first_record: number;
  last_record: number;
  start: number | null;
  end: number | null;
  points: number;
  status: "active" | "ended";
  detected_at: string;
  detected_record: number;
  updated_at: string;
  context: Record<string, unknown>;
}
export interface Timeline {
  origin: "simulated" | "stored";
  persistent: boolean;
  total: number;
  events: TimelineEvent[];
  runs: { run_id: string; created_at: string; epoch_ms: number; rate: number }[];
  run: string | null;
}
export interface Analysis {
  generated_at: string;
  trace: Trace;
  timeline: Timeline;
  live: { sequence: number; anomaly: string | null } | null;
  dataset: { id: string; name: string; subtitle: string; outcome_label: string; source: string };
  filter: {
    param: string;
    param_label: string;
    unit: string;
    group: string;
    window: number;
    subgroup: number;
    bin_size: number;
  };
  summary: {
    rows: number;
    rows_available: number;
    param: Param & { mean: number; std: number; min: number; max: number; latest: number };
    outcome: string;
    defects: number;
    defect_rate: number;
    control_share: number;
    health: number;
    health_label: string;
    unit: string;
    time_start: string | null;
    time_end: string | null;
    group: string;
  };
  charts: Charts;
  prediction: Prediction;
  alerts: Alert[];
}

export type ChartKind =
  | "individuals"
  | "moving_range"
  | "xbar"
  | "r"
  | "s"
  | "ewma"
  | "cusum"
  | "pchart"
  | "trend";

export type View = "all" | "mean" | "variation" | "forecast";
