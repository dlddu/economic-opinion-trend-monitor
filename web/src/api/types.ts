// Mirrors the JSON shapes returned by the Go serving handlers.
// The data-lake field types ultimately come from contracts/ via codegen; these
// are the hand-kept serving-API view.

export type Axis = "KR" | "US" | "GLOBAL";

/** A source axis, or ALL — every axis's sources folded as one. Only dashboard and trend serve it. */
export type AxisScope = Axis | "ALL";

export interface SentimentDistribution {
  positive: number;
  neutral: number;
  negative: number;
  mixed: number;
  unanalyzed: number;
}

export interface RankRow {
  rank: number;
  subject: string;
  normalized_share: number;
  raw_count: number;
  spark: number[];
  delta: number;
}

export type DashRange = "24h" | "7d" | "30d";
export type BucketUnit = "hour" | "day" | "week";

/** One row of the dashboard ranking — the latest bucket, drawn over the window. */
export interface DashRow {
  rank: number;
  subject: string;
  normalized_share: number;
  raw_count: number;
  raw_rank: number;
  spark: number[];
  delta: number;
  is_new: boolean;
}

export interface DashBasis {
  range: DashRange;
  unit: BucketUnit;
  window_start: string;
  window_end: string;
  has_baseline: boolean;
  bucket: string;
  buckets: string[];
  empty_window: boolean;
  last_bucket: string;
}

export interface DashSummary {
  collected: number | null;
  collected_prev: number | null;
  analyzed: number;
  coverage: number;
  low_confidence: number;
}

export interface DashboardResponse {
  axis: AxisScope;
  normalized: boolean;
  basis: DashBasis;
  summary: DashSummary | null;
  top_subjects: DashRow[];
}

export interface AxisColumn {
  axis: Axis;
  top_subjects: RankRow[];
  sentiment: SentimentDistribution;
}

export interface TrendPoint {
  time_bucket: string;
  normalized_share: number;
  raw_count: number;
}

/** One subject's line. Exactly one series in a response is `selected`. */
export interface TrendSeries {
  subject: string;
  selected: boolean;
  latest_share: number;
  delta: number;
  points: TrendPoint[];
}

export interface TrendResponse {
  axis: AxisScope;
  subject: string;
  basis: {
    bucket_unit: string;
    first_bucket: string;
    latest_bucket: string;
    buckets: string[];
    normalized: boolean;
  };
  series: TrendSeries[];
}

// The subject view (AC3.4, AC3.6, AC3.8). Distribution is the share the aggregation
// normalized across sources (AC3.1) and RawDistribution the plain count share, so the
// screen can offer 정규화 전/후 from one read. Unanalyzed stays its own share of the
// whole in both (AC2.5).
export interface SubjectSentimentShare {
  positive: number;
  neutral: number;
  negative: number;
  mixed: number;
  unanalyzed: number;
}

// One bucket of one subject. Total counts every article that mentioned the subject,
// analyzed or not, and AnalyzedTotal the ones behind the four ratios.
export interface SubjectSentimentPoint {
  time_bucket: string;
  distribution: SubjectSentimentShare;
  raw_distribution: SubjectSentimentShare;
  analyzed_total: number;
  total: number;
}

// The period view of one subject: its buckets of the chosen unit folded together.
export interface SubjectSentimentSummary {
  subject: string;
  source_id: string;
  distribution: SubjectSentimentShare;
  raw_distribution: SubjectSentimentShare;
  analyzed_total: number;
  total: number;
}

export interface SentimentPoint {
  time_bucket: string;
  distribution: SentimentDistribution;
  analyzed_total: number;
}

/** One axis at the comparison bucket. */
export interface SentimentAxisRow {
  axis: Axis;
  distribution: SentimentDistribution;
  analyzed_total: number;
  present: boolean;
}

export interface SentimentResponse {
  axis: Axis;
  basis: {
    bucket_unit: string;
    first_bucket: string;
    latest_bucket: string;
    buckets: string[];
    normalized: boolean;
  };
  series: SentimentPoint[];
  by_axis: SentimentAxisRow[];
  // The subject view: what the picker offers, the selected subject's period view
  // and its buckets (AC3.6, AC3.8).
  subjects: string[];
  subject: SubjectSentimentSummary | null;
  subject_series: SubjectSentimentPoint[];
  subject_unit: string;
}

/** One subject counted two ways at the same bucket (AC3.1, AC3.8). */
export interface FairnessRow {
  rank: number;
  subject: string;
  raw_count: number;
  raw_share: number;
  normalized_share: number;
  delta: number;
  spark: number[];
}

export interface FairnessResponse {
  axis: Axis;
  basis: {
    bucket_unit: string;
    time_bucket: string;
    raw_total: number;
    normalized: boolean;
    method: string;
  };
  rows: FairnessRow[];
}

export type SpikeBaseline = "7d" | "30d";

export interface SpikeRow {
  rank: number;
  subject: string;
  raw_count: number;
  normalized_share: number;
  baseline_raw: number;
  baseline_share: number;
  raw_multiple: number | null;
  normalized_multiple: number | null;
  is_new: boolean;
  spike: boolean;
  normalized_away: boolean;
}

export interface SpikesResponse {
  axis: AxisScope;
  basis: {
    bucket_unit: string;
    time_bucket: string;
    baseline: SpikeBaseline;
    baseline_buckets: string[];
    has_baseline: boolean;
    threshold: number;
  };
  rows: SpikeRow[];
}

export interface ContributionRow {
  record_id: string;
  source_id: string;
  title: string;
  source_url: string;
  collected_at: string;
  body_hash: string;
  body_available: boolean;
  body_duplicate: boolean;
  body_shares: number;
  // AC3.12: an article row carries the sentiment. Null (or absent) means the
  // article has no analysed verdict — AC2.5 keeps low-confidence records aside
  // rather than forcing them into one of the four classes.
  sentiment?: string | null;
  analysis_status?: string;
}

export interface ContributionSource {
  source_id: string;
  listed: number;
  raw_share: number;
  normalized_contribution: number;
}

export interface ContributionsResponse {
  basis: {
    axis: Axis;
    subject: string;
    bucket_unit: string;
    time_bucket: string;
    source: string;
    raw_count: number;
    total: number;
    listed: number;
    analyzer_version: string;
  };
  sources: ContributionSource[];
  concentration: { top_source_id: string; top_share: number; source_count: number };
  rows: ContributionRow[];
}

export interface SourceContributionRow {
  source_id: string;
  raw_count: number;
  raw_share: number;
  normalized_contribution: number;
}

export interface SourceContributionsResponse {
  basis: {
    axis: Axis;
    subject: string;
    bucket_unit: string;
    time_bucket: string;
    raw_count: number;
    normalized_share: number;
    raw_total: number;
    normalized_total: number;
    method: string;
  };
  concentration: {
    top_source_id: string;
    top_share: number;
    source_count: number;
  };
  rows: SourceContributionRow[];
}

export interface CompareResponse {
  basis: {
    time_bucket: string;
    bucket_unit: string;
    normalized: boolean;
  };
  axes: AxisColumn[];
}

/** One hop of the Bronze → Silver → Gold path (`CMP-crumb`). */
export interface TraceCrumbStep {
  layer: "bronze" | "silver" | "gold";
  label: string;
  present: boolean;
}

export interface TraceBronze {
  record_id: string;
  source_id: string;
  axis: string;
  title: string;
  source_url: string;
  body_hash: string;
  body_available: boolean;
  body_preserved: boolean;
  body_text: string;
  body_first_seen_at: string;
  body_first_seen_cycle: string;
}

export interface TraceSilver {
  analysis_status: "analyzed" | "low_confidence" | "unanalyzed";
  sentiment: "positive" | "neutral" | "negative" | "mixed" | null;
  sentiment_rationale: string | null;
  target_countries: string[];
  narrative_subjects: string[];
  // AC3.12: the analysis result an opened article shows — 서술 대상 · 카테고리 ·
  // 분위기. The contract makes categories optional, so this is an empty list
  // when the analysis carries none.
  subject_categories?: string[];
  confidence: number;
  analyzed_at: string;
  analyzer_version: string;
}

export interface TraceIngestion {
  collected_at: string;
  collection_cycle: string;
  rank: number;
  view_count: number;
}

export interface TraceResponse {
  record_id: string;
  selection: "requested" | "auto" | "requested-missing" | "empty";
  found: boolean;
  crumb: TraceCrumbStep[];
  bronze: TraceBronze | null;
  silver: TraceSilver | null;
  ingestion: TraceIngestion;
}

export interface ReprocessBucket {
  cycle: string;
  kept: number;
  done: number;
  todo: number;
}

export interface ReprocessSource {
  source_id: string;
  kept: number;
}

/** What the (range, axis, source) selection holds, sized against the target analyzer version. */
export interface ReprocessScope {
  range: "24h" | "7d" | "30d";
  since: string;
  axis: Axis;
  source: string;
  sources: ReprocessSource[];
  total: number;
  already: number;
  todo: number;
  buckets: ReprocessBucket[];
  throughput_per_minute: number | null;
  eta_minutes: number | null;
}

export interface ReprocessVersion {
  analyzer_version: string;
  records: number;
  first_analyzed_at: string;
  last_analyzed_at: string;
}

/** One subject's raw mention share under each of two analyzer versions (PAT-before-after). */
export interface ReprocessCompareRow {
  subject: string;
  before_share: number;
  after_share: number;
  delta: number;
}

export interface ReprocessCompare {
  available: boolean;
  reason: "" | "no-silver" | "single-version";
  before_version: string;
  after_version: string;
  rows: ReprocessCompareRow[];
  unanalyzed_share: { before: number; after: number };
}

export interface ReprocessRun {
  name: string;
  kind: "sample" | "run" | "publish";
  phase: "Pending" | "Running" | "Succeeded" | "Failed" | "Error" | string;
  message: string;
  started_at: string;
  finished_at: string;
  parameters: Record<string, string>;
  annotations: Record<string, string>;
}

/** One publish/rollback the batch recorded; the last one names the version Gold serves. */
export interface ReprocessDecision {
  decided_at: string;
  decision: "publish" | "rollback";
  analyzer_version: string;
  memo: string;
  notify_consumer: boolean;
}

export interface ReprocessTrigger {
  available: boolean;
  note: string;
  serving_version: string;
  decisions: ReprocessDecision[];
  runs: ReprocessRun[];
}

export interface ReprocessResponse {
  scope: ReprocessScope;
  target_version: string;
  versions: ReprocessVersion[];
  compare: ReprocessCompare;
  trigger: ReprocessTrigger;
}

export interface ReprocessSubmit {
  range: ReprocessScope["range"];
  axis: Axis;
  source: string;
  analyzer_version: string;
  sample_size?: number;
  sample_mode?: "random" | "recent";
  batch_size?: number;
}

export interface ReprocessPublish {
  decision: ReprocessDecision["decision"];
  analyzer_version: string;
  memo: string;
  notify_consumer: boolean;
}

export interface RunStage {
  stage_name: string;
  stage_status: string;
  stage_started_at: string;
  stage_ended_at?: string | null;
  duration_ms: number;
  input_count: number;
  output_count: number;
  outcomes: { outcome_name: string; outcome_count: number }[];
  failure_reason?: string | null;
  source_failures: { source_id: string; source_failure_reason: string }[];
}

export interface DebugCall {
  call_id: string;
  run_id: string;
  analyzer_version: string;
  call_model: string;
  call_temperature: number | null;
  prompt_system: string;
  prompt_user: string;
  prompt_sha256: string;
  response_raw: string | null;
  call_outcome: string;
  call_failure_reason: string | null;
  call_attempt_count: number;
  called_at: string;
  duration_ms: number;
  reused_from_call_id: string | null;
}

export interface DebugExchange {
  state: "call" | "no-call" | "call-record-absent" | "unrecorded";
  no_call_reason: string | null;
  call_id: string | null;
  call: DebugCall | null;
  reused_from: DebugCall | null;
}

export interface DebugVersion {
  analyzer_version: string;
  analyzed_at: string;
  analysis_status: string;
  sentiment: string | null;
  confidence: number;
  target_countries: string[];
  narrative_subjects: string[];
  run_id: string;
  selected: boolean;
  exchange: DebugExchange;
}

export interface DebugTally {
  name: string;
  count: number;
}

export interface DebugSymptoms {
  records: number;
  calls: number;
  analysis_status: DebugTally[];
  call_outcome: DebugTally[];
  no_call_reason: DebugTally[];
}

export interface DebugRun {
  run_id: string;
  run_trigger: string;
  run_started_at: string;
  run_ended_at: string | null;
  run_status: string;
  stages: RunStage[];
  symptoms: DebugSymptoms;
}

export interface DebugResponse {
  record_id: string;
  selection: "requested" | "requested-missing" | "auto" | "empty" | string;
  found: boolean;
  versions: DebugVersion[];
  run: DebugRun | null;
  input: DebugInput | null;
}

export interface DebugBodyVersion {
  body_hash: string;
  first_seen_at: string;
  first_seen_cycle: string;
  raw_text: string;
  analyzed: boolean;
  latest: boolean;
}

export interface DebugInput {
  title: string;
  source_url: string;
  body_available: boolean;
  body_hash: string;
  versions: DebugBodyVersion[];
}

export interface DebugRecordRow {
  record_id: string;
  title: string;
  source_id: string;
  collected_at: string;
  analysis_status: string;
  sentiment: string | null;
  confidence: number;
  analyzer_version: string;
  analyzed_at: string;
  run_id: string;
  versions: number;
  exchange_state: string;
  call_outcome: string | null;
  no_call_reason: string | null;
}

export interface SourceMatrixCell {
  subject: string;
  raw_count: number;
  share: number;
  normalized_contribution: number;
}

export interface SourceMatrixRow {
  source_id: string;
  axis: string;
  article_count: number;
  mention_count: number;
  no_articles: boolean;
  below_min_sample: boolean;
  cells: SourceMatrixCell[];
}

export interface SourceMatrixResponse {
  basis: {
    axis: string;
    bucket_unit: string;
    time_bucket: string;
    min_sample: number;
    method: string;
  };
  subjects: string[];
  rows: SourceMatrixRow[];
}

export interface DebugRecordsResponse {
  query: string;
  run_id: string;
  symptom: string;
  total: number;
  matched: number;
  limit: number;
  truncated: boolean;
  rows: DebugRecordRow[];
}
