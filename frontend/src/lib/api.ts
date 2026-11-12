import type { Analysis, DatasetMeta } from "./types";

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { signal });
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

export function analyze(q: AnalyzeQuery, signal?: AbortSignal) {
  const params = new URLSearchParams({
    param: q.param,
    window: String(q.window),
    subgroup: String(q.subgroup),
  });
  if (q.group) params.set("group", q.group);
  return request<Analysis>(`/api/datasets/${encodeURIComponent(q.dataset)}/analyze?${params}`, signal);
}
