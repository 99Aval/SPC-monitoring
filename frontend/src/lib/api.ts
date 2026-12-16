import type { Analysis, DatasetMeta } from "./types";

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

async function request<T>(path: string, signal?: AbortSignal, method = "GET"): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { signal, method });
  if (!response.ok) {
    let detail = `The server answered ${response.status}.`;
    try {
      const body = await response.json();
      if (body?.detail) detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* body was not JSON */
    }
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

export function getDatasets(signal?: AbortSignal) {
  return request<DatasetMeta[]>("/api/datasets", signal);
}

export interface AnalyzeQuery {
  dataset: string;
  param: string;
  group: string;
  window: number;
  subgroup: number;
}

export function analyze(q: AnalyzeQuery, signal: AbortSignal, session: string | null, inject: boolean) {
  const params = new URLSearchParams({
    param: q.param,
    window: String(q.window),
    subgroup: String(q.subgroup),
  });
  if (q.group) params.set("group", q.group);
  const path = `/api/datasets/${encodeURIComponent(q.dataset)}`;
  if (session) {
    params.set("session", session);
    if (inject) params.set("inject", "true");
    return request<Analysis>(`${path}/live?${params}`, signal, "POST");
  }
  return request<Analysis>(`${path}/analyze?${params}`, signal);
}
