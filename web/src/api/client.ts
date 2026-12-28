// Thin fetch layer over the Go serving API. In dev, Vite proxies /api to the
// Go process (see vite.config.ts); in prod, Go serves this build under the same
// origin — so a relative /api base works in both.

import type {
  Axis,
  AxisScope,
  BucketUnit,
  CompareResponse,
  ContributionsResponse,
  SourceContributionsResponse,
  DashboardResponse,
  DashRange,
  DebugRecordsResponse,
  DebugResponse,
  FairnessResponse,
  ReprocessPublish,
  ReprocessResponse,
  ReprocessRun,
  ReprocessSubmit,
  SentimentResponse,
  SourceMatrixResponse,
  SpikeBaseline,
  SpikesResponse,
  TraceResponse,
  TrendResponse,
} from "./types";

const BASE = "/api";

// ApiError keeps the status and the `{error}` code a read route answered with, so a screen can
// tell a state it explains (the debug index not built yet) from a failure.
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(message);
  }
}

export async function getJSON<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = signal ? await fetch(`${BASE}${path}`, { signal }) : await fetch(`${BASE}${path}`);
  if (!res.ok) {
    let code: string | null = null;
    try {
      const err = (await res.json()) as { error?: unknown };
      if (typeof err.error === "string") code = err.error;
    } catch {
      // A non-JSON failure keeps the status line alone.
    }
    throw new ApiError(`GET ${BASE}${path} -> ${res.status} ${res.statusText}`, res.status, code);
  }
  return (await res.json()) as T;
}

// The write routes answer a refusal with `{error}` in the operator's words; that text is what the screen shows.
export async function postJSON<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err.error) detail = err.error;
    } catch {
      // A non-JSON refusal keeps the status line.
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export const api = {
  health: () => getJSON<{ status: string }>("/health"),
  dashboard: (axis: AxisScope = "KR", range: DashRange = "7d", unit: BucketUnit = "day") =>
    getJSON<DashboardResponse>(`/dashboard?axis=${axis}&range=${range}&unit=${unit}`),
  compare: () => getJSON<CompareResponse>("/compare"),
  trend: (axis: AxisScope = "KR", subject?: string, unit?: string) =>
    getJSON<TrendResponse>(
      `/trend?axis=${axis}${subject ? `&subject=${encodeURIComponent(subject)}` : ""}${unit ? `&unit=${unit}` : ""}`,
    ),
  // The axis is a query parameter, not a client-side filter: the comparison
  // bucket is chosen over all axes, so the server has to see them all.
  sentiment: (axis: Axis = "KR", subject?: string, unit?: string, sourceId?: string) =>
    getJSON<SentimentResponse>(
      `/sentiment?axis=${axis}` +
        (subject ? `&subject=${encodeURIComponent(subject)}` : "") +
        (unit ? `&unit=${unit}` : "") +
        (sourceId ? `&source_id=${encodeURIComponent(sourceId)}` : ""),
    ),
  fairness: (axis: Axis = "KR", unit = "", timeBucket = "") =>
    getJSON<FairnessResponse>(
      `/fairness?axis=${axis}` +
        (unit ? `&unit=${encodeURIComponent(unit)}` : "") +
        (timeBucket ? `&time_bucket=${encodeURIComponent(timeBucket)}` : ""),
    ),
  spikes: (axis: AxisScope = "KR", baseline: SpikeBaseline = "7d") =>
    getJSON<SpikesResponse>(`/spikes?axis=${axis}&baseline=${baseline}`),
  contributions: (axis: Axis = "KR", subject = "", unit = "", timeBucket = "", source = "") =>
    getJSON<ContributionsResponse>(
      `/contributions?axis=${axis}` +
        (subject ? `&subject=${encodeURIComponent(subject)}` : "") +
        (unit ? `&unit=${encodeURIComponent(unit)}` : "") +
        (timeBucket ? `&time_bucket=${encodeURIComponent(timeBucket)}` : "") +
        (source ? `&source=${encodeURIComponent(source)}` : ""),
    ),
  sourceContributions: (axis: Axis = "KR", subject = "", unit = "", timeBucket = "") =>
    getJSON<SourceContributionsResponse>(
      `/source-contributions?axis=${axis}` +
        (subject ? `&subject=${encodeURIComponent(subject)}` : "") +
        (unit ? `&unit=${encodeURIComponent(unit)}` : "") +
        (timeBucket ? `&time_bucket=${encodeURIComponent(timeBucket)}` : ""),
    ),
  sourceMatrix: () => getJSON<SourceMatrixResponse>("/source-matrix"),
  trace: (recordId?: string) =>
    getJSON<TraceResponse>(
      `/trace${recordId ? `?record_id=${encodeURIComponent(recordId)}` : ""}`,
    ),
  // The selection is server-side: the range window, the axis and the source
  // filter all change which Bronze records are counted, so every control
  // round-trips rather than filtering a fetched list.
  reprocess: (range: ReprocessResponse["scope"]["range"] = "7d", axis: Axis = "KR", source = "") =>
    getJSON<ReprocessResponse>(
      `/reprocess?range=${range}&axis=${axis}${source ? `&source=${encodeURIComponent(source)}` : ""}`,
    ),
  reprocessSample: (body: ReprocessSubmit) =>
    postJSON<{ run: ReprocessRun }>("/reprocess/sample", body),
  reprocessRun: (body: ReprocessSubmit) => postJSON<{ run: ReprocessRun }>("/reprocess/run", body),
  reprocessPublish: (body: ReprocessPublish) =>
    postJSON<{ run: ReprocessRun }>("/reprocess/publish", body),
  reprocessRuns: () => getJSON<{ runs: ReprocessRun[] }>("/reprocess/runs"),
  debug: (recordId?: string, signal?: AbortSignal) =>
    getJSON<DebugResponse>(
      `/debug${recordId ? `?record_id=${encodeURIComponent(recordId)}` : ""}`,
      signal,
    ),
  debugRecords: (q = "", runId = "", symptom = "", signal?: AbortSignal) =>
    getJSON<DebugRecordsResponse>(
      `/debug/records?q=${encodeURIComponent(q)}` +
        `&run_id=${encodeURIComponent(runId)}` +
        `&symptom=${encodeURIComponent(symptom)}`,
      signal,
    ),
  screen: (name: string) => getJSON<unknown>(`/${name}`),
};
