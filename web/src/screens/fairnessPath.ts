import type { Axis, AxisScope, SpikeBaseline } from "../api/types";

export interface FairnessBucket {
  unit: string;
  timeBucket: string;
}

export function fairnessPath(
  axis: Axis,
  subject?: string | null,
  baseline?: SpikeBaseline,
  bucket?: FairnessBucket | null,
): string {
  const params = new URLSearchParams({ axis });
  if (subject) params.set("subject", subject);
  if (baseline && baseline !== "7d") params.set("baseline", baseline);
  if (bucket?.timeBucket) {
    if (bucket.unit) params.set("unit", bucket.unit);
    params.set("time_bucket", bucket.timeBucket);
  }
  return `/fairness?${params.toString()}`;
}

// sourceTrendPath is the cell's third branch: the subject's trend as that
// collector contributed it. The collector condition is part of the path, so the
// screen it opens can say which condition the numbers answer.
export function sourceTrendPath(axis: string, subject: string, sourceId: string): string {
  const params = new URLSearchParams({ axis, subject, source_id: sourceId });
  return `/trend?${params.toString()}`;
}

export function fairnessAxis(axis: AxisScope): Axis | null {
  return axis === "ALL" ? null : axis;
}

export const PICK_ONE_AXIS = "축을 하나 고르면 넘어갈 수 있습니다 — 공정성 화면은 한 축 안에서 수집원을 가릅니다.";
